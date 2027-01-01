"use strict";

const fs = require("fs");
const path = require("path");
const https = require("https");
const http = require("http");
const crypto = require("crypto");
const { spawnSync } = require("child_process");
const {selectRuntime,denoVersion}=require("./runtime-tools");

const ROOT = path.resolve(process.env.YTDFORGE_DATA_ROOT||__dirname);
const TOOLS = path.join(ROOT, "tools");
const STAMP = path.join(TOOLS, ".last-deno-check");
const UPDATE_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
const UA = "YTDForge/"+require("./package.json").version+" tool bootstrap";
const YTDLP_RELEASE_BASE = process.env.YTDL_BOOTSTRAP_YTDLP_BASE || "https://github.com/yt-dlp/yt-dlp/releases/latest/download";
const FFMPEG_RELEASE_BASE = process.env.YTDL_BOOTSTRAP_FFMPEG_BASE || "https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/latest/download";
const DENO_RELEASE_BASE = process.env.YTDL_BOOTSTRAP_DENO_BASE || "https://github.com/denoland/deno/releases/latest/download";

fs.mkdirSync(TOOLS, { recursive: true });

function executableName(base) {
  return process.platform === "win32" ? `${base}.exe` : base;
}

function ytDlpAsset() {
  if (process.platform === "win32") {
    return process.arch === "arm64" ? "yt-dlp_arm64.exe" : "yt-dlp.exe";
  }
  if (process.platform === "linux" && process.arch === "x64") return "yt-dlp_linux";
  if (process.platform === "linux" && process.arch === "arm64") return "yt-dlp_linux_aarch64";
  // The official Unix zipimport executable works on Linux/macOS/BSD with Python.
  return "yt-dlp";
}

function denoAsset() {
  const p = process.platform;
  const a = process.arch;
  if (p === "linux" && a === "x64") return "deno-x86_64-unknown-linux-gnu.zip";
  if (p === "linux" && a === "arm64") return "deno-aarch64-unknown-linux-gnu.zip";
  if (p === "darwin" && a === "x64") return "deno-x86_64-apple-darwin.zip";
  if (p === "darwin" && a === "arm64") return "deno-aarch64-apple-darwin.zip";
  if (p === "win32" && a === "arm64") return "deno-aarch64-pc-windows-msvc.zip";
  if (p === "win32" && a === "x64") return "deno-x86_64-pc-windows-msvc.zip";
  return null;
}

function requestToFile(url, destination, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 10) return reject(new Error("Too many redirects"));
    const lib = url.startsWith("https:") ? https : http;
    const req = lib.get(url, { headers: { "User-Agent": UA, Accept: "*/*" } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        const next = new URL(res.headers.location, url).toString();
        return requestToFile(next, destination, redirects + 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} downloading ${url}`));
      }
      const out = fs.createWriteStream(destination, { mode: 0o755 });
      res.on("error",e=>{out.destroy();reject(e);});
      res.pipe(out);
      out.on("finish", () => out.close(resolve));
      out.on("error", reject);
    });
    req.setTimeout(45000, () => req.destroy(new Error("Download timed out")));
    req.on("error", reject);
  });
}

function requestText(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 10) return reject(new Error("Too many redirects"));
    const lib = url.startsWith("https:") ? https : http;
    const req = lib.get(url, { headers: { "User-Agent": UA, Accept: "text/plain,*/*" } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        const next = new URL(res.headers.location, url).toString();
        return requestText(next, redirects + 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} downloading ${url}`));
      }
      const chunks=[];let size=0;
      res.on("data",chunk=>{size+=chunk.length;if(size>4*1024*1024){res.destroy(new Error("Metadata exceeds size limit"));return;}chunks.push(chunk);});
      res.on("error",reject);
      res.on("end",()=>{
        const raw=Buffer.concat(chunks);
        // PowerShell-generated files may have a UTF-16 BOM.
        if(raw[0]===0xff&&raw[1]===0xfe)return resolve(raw.subarray(2).toString("utf16le"));
        if(raw[0]===0xfe&&raw[1]===0xff){const body=Buffer.from(raw.subarray(2));if(body.length%2)return reject(Error("Invalid UTF-16 checksum."));return resolve(body.swap16().toString("utf16le"));}
        resolve(raw.toString("utf8").replace(/^\uFEFF/,""));
      });
    });
    req.setTimeout(45000, () => req.destroy(new Error("Download timed out")));
    req.on("error", reject);
  });
}

function sha256(file) {
  const h = crypto.createHash("sha256");
  const fd=fs.openSync(file,"r"),buf=Buffer.alloc(1024*1024);
  try{let n;while((n=fs.readSync(fd,buf,0,buf.length,null))>0)h.update(buf.subarray(0,n));}finally{fs.closeSync(fd);}
  return h.digest("hex");
}

function expectedHash(text, filename) {
  const content=String(text||"").replace(/^\uFEFF/,"").trim();
  const basename=value=>path.win32.basename(String(value).trim());
  if(/^[0-9a-f]{64}$/i.test(content))return content.toLowerCase();
  const hashes=[];
  for(const line of content.split(/\r?\n/)){
    const m=line.trim().match(/^([0-9a-f]{64})\s+\*?(.+)$/i);
    if(m&&basename(m[2])===filename)hashes.push(m[1].toLowerCase());
  }
  // Windows Deno releases have used PowerShell Get-FileHash list and table
  // output. Bind the digest to the exact requested asset and SHA256 algorithm.
  const fields={};
  let duplicate=false;
  for(const line of content.split(/\r?\n/)){
    const m=line.match(/^\s*(Algorithm|Hash|Path)\s*:\s*(.*?)\s*$/i);
    if(m){const k=m[1].toLowerCase();if(Object.hasOwn(fields,k))duplicate=true;fields[k]=m[2];}
    const table=line.trim().match(/^SHA256\s+([0-9a-f]{64})\s+(.+)$/i);
    if(table&&basename(table[2])===filename)hashes.push(table[1].toLowerCase());
  }
  if(Object.keys(fields).length){
    if(duplicate||!/^SHA256$/i.test(fields.algorithm||"")||!/^([0-9a-f]{64})$/i.test(fields.hash||"")||basename(fields.path||"")!==filename)return null;
    hashes.push(fields.hash.toLowerCase());
  }
  return hashes.length&&new Set(hashes).size===1?hashes[0]:null;
}

function verify(file, expected, label) {
  if (!expected) throw new Error(`Could not find an official SHA-256 checksum for ${label}`);
  const actual = sha256(file);
  if (actual !== expected) {
    throw new Error(`${label} checksum mismatch (expected ${expected}, got ${actual})`);
  }
}

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    encoding: "utf8",
    stdio: options.quiet ? "pipe" : "inherit",
    windowsHide: true,
    ...options,
  });
}

function commandWorks(command, args = ["--version"]) {
  try {
    const r = run(command, args, { quiet: true, timeout: 20000 });
    return r.status === 0;
  } catch {
    return false;
  }
}

function makeExecutable(file) {
  if (process.platform !== "win32") fs.chmodSync(file, 0o755);
}

function extractZip(zipFile, outputDir) {
  fs.mkdirSync(outputDir, { recursive: true });
  if (process.platform === "win32") {
    const escapedZip = zipFile.replace(/'/g, "''");
    const escapedOut = outputDir.replace(/'/g, "''");
    const r = run("powershell.exe", [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-Command",
      `Expand-Archive -LiteralPath '${escapedZip}' -DestinationPath '${escapedOut}' -Force`,
    ], { quiet: true });
    if (r.status !== 0) throw new Error((r.stderr || r.stdout || "PowerShell extraction failed").trim());
    return;
  }

  let r = run("unzip", ["-o", zipFile, "-d", outputDir], { quiet: true });
  if (r.status === 0) return;
  r = run("python3", ["-m", "zipfile", "-e", zipFile, outputDir], { quiet: true });
  if (r.status !== 0) throw new Error("Could not extract Deno: install unzip or python3");
}

function replaceTool(source, target) {
  const backup = target + ".previous";
  if (fs.existsSync(backup)) {
    if (!fs.existsSync(target)) fs.renameSync(backup, target);
    else fs.unlinkSync(backup);
  }
  if (fs.existsSync(target)) fs.renameSync(target, backup);
  try { fs.renameSync(source, target); }
  catch (error) {
    if (fs.existsSync(backup)) fs.renameSync(backup, target);
    throw error;
  }
  if (fs.existsSync(backup)) fs.unlinkSync(backup);
}

async function installYtDlp(target) {
  const asset = ytDlpAsset();
  const base = YTDLP_RELEASE_BASE;
  const tmp = `${target}.download-${process.pid}${process.platform === "win32" ? ".exe" : ""}`;
  console.log(`Downloading current yt-dlp (${asset})...`);
  try {
    const sums = await requestText(`${base}/SHA2-256SUMS`);
    await requestToFile(`${base}/${asset}`, tmp);
    verify(tmp, expectedHash(sums, asset), asset);
    makeExecutable(tmp);
    if (!commandWorks(tmp)) throw new Error("Downloaded yt-dlp failed its version check");
    replaceTool(tmp, target);
  } finally {
    try { fs.unlinkSync(tmp); } catch {}
  }
}

async function installDeno(target) {
  const asset = denoAsset();
  if (!asset) throw Error("No managed Deno archive for this platform.");
  const base = DENO_RELEASE_BASE;
  const temp = fs.mkdtempSync(path.join(TOOLS,".deno-"));
  // Expand-Archive on Windows requires the original .zip extension.
  const zip = path.join(temp,asset), extractDir=path.join(temp,"extract");
  console.log(`Preparing Deno runtime (${asset})...`);
  try {
    const sumText = await requestText(`${base}/${asset}.sha256sum`);
    const expected=expectedHash(sumText,asset);
    if(!expected)throw Error("Could not find an official SHA-256 checksum for "+asset);
    console.log("Downloading verified-source Deno archive...");
    await requestToFile(`${base}/${asset}`,zip);
    verify(zip,expected,asset);
    extractZip(zip, extractDir);
    const extracted = path.join(extractDir, executableName("deno"));
    if (!fs.existsSync(extracted)) throw new Error("Deno archive did not contain the expected executable");
    makeExecutable(extracted);
    const check=run(extracted,["--version"],{quiet:true,timeout:20000});
    if(check.status!==0||!denoVersion(check.stdout))throw Error("Downloaded Deno did not pass the supported version check.");
    replaceTool(extracted,target);
    console.log("Deno ready (verified SHA-256).");
    return true;
  } finally {
    fs.rmSync(temp,{recursive:true,force:true});
  }
}

function ffmpegAsset(platform=process.platform,arch=process.arch) {
  if(platform==="win32"&&arch==="x64")return "ffmpeg-n8.1-latest-win64-gpl-8.1.zip";
  if(platform==="win32"&&arch==="arm64")return "ffmpeg-n8.1-latest-winarm64-gpl-8.1.zip";
  if(platform==="linux"&&arch==="x64")return "ffmpeg-n8.1-latest-linux64-gpl-8.1.tar.xz";
  if(platform==="linux"&&arch==="arm64")return "ffmpeg-n8.1-latest-linuxarm64-gpl-8.1.tar.xz";
  return null;
}
function findFile(dir,name){
  for(const e of fs.readdirSync(dir,{withFileTypes:true})){
    const f=path.join(dir,e.name);
    if(e.isFile()&&e.name===name)return f;
    if(e.isDirectory()){const found=findFile(f,name);if(found)return found;}
  }
}
function toolReady(name,env){
  const local=path.join(TOOLS,executableName(name));
  const sibling=name==="ffprobe"&&process.env.FFMPEG_PATH&&path.isAbsolute(process.env.FFMPEG_PATH)?path.join(path.dirname(process.env.FFMPEG_PATH),executableName("ffprobe")):null;
  return commandWorks(process.env[env]||(sibling&&fs.existsSync(sibling)?sibling:fs.existsSync(local)?local:name),["-version"]);
}
async function installFFmpeg(){
  const asset=ffmpegAsset();if(!asset)throw Error("No managed FFmpeg archive for this platform; install FFmpeg and FFprobe externally.");
  const temp=fs.mkdtempSync(path.join(TOOLS,".ffmpeg-")),archive=path.join(temp,asset),dest=path.join(temp,"extract");
  const moved=[],backups=[];
  try{
    console.log("Downloading FFmpeg + FFprobe ("+asset+")...");
    const sums=await requestText(FFMPEG_RELEASE_BASE+"/checksums.sha256");
    await requestToFile(FFMPEG_RELEASE_BASE+"/"+asset,archive);
    verify(archive,expectedHash(sums,asset),asset);
    fs.mkdirSync(dest);
    if(asset.endsWith(".zip"))extractZip(archive,dest);
    else if(run("tar",["-xJf",archive,"-C",dest],{quiet:true,timeout:180000}).status!==0)throw Error("Could not extract FFmpeg archive (tar/xz required).");
    const pair=["ffmpeg","ffprobe"].map(name=>{
      const source=findFile(dest,executableName(name)),target=path.join(TOOLS,executableName(name));
      if(!source)throw Error("Missing "+name+" in verified archive.");
      makeExecutable(source);if(!commandWorks(source,["-version"]))throw Error(name+" failed the version check.");
      return {source,target};
    });
    for(const {target} of pair)if(fs.existsSync(target)){const backup=path.join(temp,path.basename(target)+".previous");fs.renameSync(target,backup);backups.push({target,backup});}
    for(const {source,target} of pair){fs.renameSync(source,target);moved.push(target);}
    const licenseDir=path.join(TOOLS,"ffmpeg-license");fs.mkdirSync(licenseDir,{recursive:true});
    for(const name of ["LICENSE","LICENSE.txt","COPYING","COPYING.GPLv3","README.txt"]){const source=findFile(dest,name);if(source)fs.copyFileSync(source,path.join(licenseDir,name));}
    fs.writeFileSync(path.join(licenseDir,"SOURCE.txt"),FFMPEG_RELEASE_BASE+"\n"+asset+"\nSHA-256: "+expectedHash(sums,asset)+"\nhttps://ffmpeg.org/\nhttps://github.com/FFmpeg-Builds/FFmpeg-Builds\n");
    console.log("FFmpeg + FFprobe ready (verified SHA-256).");
  }catch(e){for(const target of moved)try{fs.unlinkSync(target);}catch{}for(const {target,backup} of backups)fs.renameSync(backup,target);throw e;}
  finally{fs.rmSync(temp,{recursive:true,force:true});}
}
function stampIsFresh() {
  try {
    const value = Number(fs.readFileSync(STAMP, "utf8").trim());
    return Number.isFinite(value) && Date.now() - value < UPDATE_INTERVAL_MS;
  } catch {
    return false;
  }
}

function writeStamp() {
  fs.writeFileSync(STAMP, String(Date.now()), "utf8");
}

async function main() {
  const ytTarget = path.join(TOOLS, executableName("yt-dlp"));
  const denoTarget = path.join(TOOLS, executableName("deno"));
  let installedYt = false, failed=false;
  const repair=process.argv.includes("--repair"),update=process.argv.includes("--update");
  console.log("Checking YTDForge dependencies (portable tools directory)...");
  try {
    if(!toolReady("ffmpeg","FFMPEG_PATH")||!toolReady("ffprobe","FFPROBE_PATH")||((repair||update)&&fs.existsSync(path.join(TOOLS,executableName("ffmpeg")))))await installFFmpeg();
    if(!toolReady("ffmpeg","FFMPEG_PATH")||!toolReady("ffprobe","FFPROBE_PATH"))throw Error("Check custom FFmpeg/FFprobe paths.");
    console.log("FFmpeg and FFprobe detected.");
  }catch(e){failed=true;console.warn("FFmpeg setup failed: "+e.message+". Download-only mode may be available; retry in Diagnostics.");}

  if (!commandWorks(ytTarget)||repair) {
    await installYtDlp(ytTarget);
    installedYt=true;
  }
  if(!installedYt){
    console.log("Checking yt-dlp for updates...");
    const y=run(ytTarget,["-U"],{quiet:true,timeout:120000});
    if(y.status!==0){failed=true;console.warn(`yt-dlp update check failed: ${(y.stderr||y.stdout||"unknown error").trim()}`);}
  }
  if(!commandWorks(ytTarget))throw Error("Managed yt-dlp did not start after installation");

  let runtime=selectRuntime({toolsDir:TOOLS});
  // Never acquire a second runtime merely because Deno is missing.
  // Update only an actively selected, app-managed Deno installation.
  const refreshDeno=runtime?.managed&&(repair||update||!stampIsFresh());
  if(!runtime||refreshDeno){
    try{await installDeno(denoTarget);writeStamp();}
    catch(error){failed=true;console.warn("Deno setup/update failed: "+error.message+". Any previously usable runtime has been retained.");}
    runtime=selectRuntime({toolsDir:TOOLS});
  }else{
    console.log("Reusing supported "+runtime.name+" runtime ("+runtime.source+"); no Deno download required.");
  }
  const ytVersion=run(ytTarget,["--version"],{quiet:true}).stdout.trim();
  console.log(`yt-dlp ready: ${ytVersion}`);
  if(runtime)console.log("JavaScript runtime: "+runtime.name+" "+runtime.version+" ("+runtime.source+")");
  else{failed=true;console.warn("JavaScript runtime: unavailable (YouTube support may be limited).");}

  if(failed)process.exitCode=1;
}

module.exports={ffmpegAsset,expectedHash,verify,installFFmpeg,installDeno};
if(require.main===module)main().catch((error) => {
  console.error(`Tool bootstrap failed: ${error.message || error}`);
  process.exitCode = 1;
});
