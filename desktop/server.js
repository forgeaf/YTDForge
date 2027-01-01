"use strict";
const http = require("node:http"), https=require("node:https");
const {config:networkConfig,guard,youtubeUrl}=require("./network");
const delivery=require("./delivery");
const downloadOrder=require("./download-order");
const {openFolder}=require("./folder-open");
const {makeMediaTools}=require("./media-tools");
const {selectRuntime}=require("./runtime-tools");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const {spawn, spawnSync} = require("node:child_process");
const {StringDecoder} = require("node:string_decoder");
const VERSION = require("./package.json").version;
const APP=__dirname, ROOT=path.resolve(process.env.YTDFORGE_DATA_ROOT||APP), PUBLIC=path.join(APP,"public"), TOOLS=path.join(ROOT,"tools");
const DESKTOP=process.env.YTDFORGE_DESKTOP==="1";
const NET=networkConfig(process.env,Number(process.env.PORT||3500)), authorize=guard(NET);
if(DESKTOP&&NET.enabled)throw Error("Desktop edition cannot run in network mode.");
const JOBS = path.join(ROOT,NET.enabled?"network-jobs":"jobs"), DATA = path.join(ROOT,NET.enabled?"network-data":"data"), LOGS=path.join(ROOT,NET.enabled?"network-logs":"logs"), STAGING=path.join(ROOT,"network-downloads");
for (const d of [JOBS,DATA,LOGS]) fs.mkdirSync(d,{recursive:true});
if(NET.enabled){fs.mkdirSync(STAGING,{recursive:true});if(fs.lstatSync(STAGING).isSymbolicLink())throw Error("Network storage must not be a symlink.");}
const STATE = path.join(DATA,"queue.json");
const PORT = Number(process.env.PORT || 3500);
if(!Number.isInteger(PORT)||PORT<1||PORT>65535)throw new Error("PORT must be an integer between 1 and 65535.");
const WIN = process.platform === "win32";
const token = crypto.randomBytes(24).toString("hex");
const active=new Map();
const childEnv={...process.env};delete childEnv.YTDFORGE_NET_PASSWORD;
if(DESKTOP)childEnv.DENO_DIR=path.join(ROOT,"cache","deno");
let jobs=[], paused=true, concurrency=3, updating=false, closing=false, storageError="", pendingProbes=0, updateMessage="";
const toolLog=path.join(LOGS,"tools.log");
function stamp(){return new Date().toISOString();}
function appLog(s){const line=stamp()+" "+s+"\n"; try{fs.appendFileSync(path.join(LOGS,"application.log"),line)}catch{}; console.log(s);}
function cleanErr(err){return String(err?.message||err).slice(0,2000);}
function save(){
  try{
    const tmp=STATE+".tmp";
    fs.writeFileSync(tmp,JSON.stringify({jobs,concurrency},null,2),{mode:0o600}); fs.renameSync(tmp,STATE);
    storageError="";
  }catch(e){paused=true;storageError="Queue storage failed: "+cleanErr(e);appLog(storageError);}
}
try{
  if(fs.existsSync(STATE)){
    const state=JSON.parse(fs.readFileSync(STATE,"utf8"));
    if(!Array.isArray(state.jobs))throw new Error("Invalid queue data");
    jobs=state.jobs; concurrency=Math.max(1,Math.min(NET.enabled?3:8,Number(state.concurrency)||3));
    for(const job of jobs)if(["running","stopping"].includes(job.status)){
      job.status="interrupted";job.error="Application exited while this job was running. Retry to resume partial files.";job.ended=stamp();
    }
    save();
  }
}catch(e){storageError="Cannot read queue history; it was preserved. "+cleanErr(e);paused=true;appLog(storageError);}
function toolPath(name,env){
  const preferred=process.env[env];
  const local=path.join(TOOLS,name+(WIN?".exe":""));
  return preferred || (fs.existsSync(local)?local:name);
}
function probe(command,args=["--version"]){
  const r=spawnSync(command,args,{encoding:"utf8",timeout:5000,windowsHide:true,maxBuffer:8*1024*1024,env:childEnv});
  return {ok:r.status===0,text:(r.stdout||r.stderr||"").trim(),error:r.error?.message};
}
let tools, updateChild;
function refreshTools(){
  const yt=toolPath("yt-dlp","YTDLP_PATH"), ff=toolPath("ffmpeg","FFMPEG_PATH");
  const y=probe(yt),f=probe(ff,["-version"]);
  const sibling=path.isAbsolute(ff)?path.join(path.dirname(ff),WIN?"ffprobe.exe":"ffprobe"):"";
  const fp=process.env.FFPROBE_PATH||(sibling&&fs.existsSync(sibling)?sibling:toolPath("ffprobe","FFPROBE_PATH")),q=probe(fp,["-version"]);
  const help=y.ok?probe(yt,["--help"]).text:"";
  const runtime=selectRuntime({toolsDir:TOOLS,env:childEnv,probe});
  const warnings=[];const date=y.text.match(/(\d{4})\.(\d{2})\.(\d{2})/);
  if(!y.ok)warnings.push("yt-dlp is missing; start managed tool setup.");else if(date&&Number(date.slice(1).join(""))<20251112)warnings.push("yt-dlp may be outdated; update managed tools.");
  if(!runtime||!help.includes("--js-runtimes"))warnings.push("A current JavaScript runtime and capable yt-dlp are recommended for YouTube extraction.");
  if(!f.ok)warnings.push("FFmpeg not detected; merging, conversion and embedding are limited.");if(!q.ok)warnings.push("FFprobe not detected; Media Tools inspection and processing are unavailable.");
  tools={warnings,ok:y.ok,version:y.text.split(/\r?\n/)[0],path:yt,managed:path.resolve(yt)===path.resolve(TOOLS,"yt-dlp"+(WIN?".exe":"")),runtime,ffmpeg:{ok:f.ok,path:ff,version:f.text.split(/\r?\n/)[0]},ffprobe:{ok:q.ok,path:fp,version:q.text.split(/\r?\n/)[0]},js:help.includes("--js-runtimes"),node:process.version,platform:process.platform,arch:process.arch};
}
refreshTools();
const media=makeMediaTools({root:ROOT,network:NET.enabled,staging:STAGING,getDownloads:()=>jobs,getTools:()=>tools,childEnv,log:appLog,openFolder,desktop:DESKTOP});
function urlValue(value){
  if(typeof value!=="string"||value.length>8192)throw new Error("Enter a valid http:// or https:// media URL.");
  const u=new URL(value.trim());if(!["http:","https:"].includes(u.protocol)||!u.hostname||u.username||u.password)throw new Error("Only HTTP(S) media URLs without embedded credentials are accepted.");
  return NET.enabled?youtubeUrl(u.href):u.href;
}
function isYT(url){const h=new URL(url).hostname.toLowerCase();return h==="youtu.be"||h==="youtube.com"||h.endsWith(".youtube.com")||h==="youtube-nocookie.com"||h.endsWith(".youtube-nocookie.com");}
function cookieArgs(o){
  if(NET.enabled){if(o.cookieMode&&o.cookieMode!=="none"||o.cookieFile)throw Error("Server-side cookies are disabled in network mode.");return [];}
  if(o.cookieMode==="browser"){
    if(!["firefox","chrome","edge","brave","chromium","opera","vivaldi","safari"].includes(o.cookieBrowser))throw new Error("Unsupported browser cookie source.");
    return ["--cookies-from-browser",o.cookieBrowser];
  }
  if(o.cookieMode==="file"){
    if(!o.cookieFile||typeof o.cookieFile!=="string"||!path.isAbsolute(o.cookieFile)||!fs.existsSync(o.cookieFile)||!fs.statSync(o.cookieFile).isFile())throw new Error("Provide an existing absolute cookies.txt file path.");
    return ["--cookies",o.cookieFile];
  }
  return [];
}
function baseArgs(url,settings){
  const a=["--ignore-config","--no-colors","--no-playlist","--socket-timeout","30"];
  if(DESKTOP)a.push("--cache-dir",path.join(ROOT,"cache","yt-dlp"));
  if(NET.enabled)a.push("--use-extractors","youtube,youtube:tab");
  if(isYT(url)&&tools.runtime&&tools.js)a.push("--js-runtimes",tools.runtime.name+":"+tools.runtime.path);
  return a.concat(cookieArgs(settings));
}
function outputDir(v){
  const raw=String(v||"downloads").trim()||"downloads";
  const abs=path.isAbsolute(raw);
  if((abs||path.win32.isAbsolute(raw))&&!DESKTOP||raw.split(/[\\/]/).some(s=>s==="..")||/[\x00-\x1f]/.test(raw))throw new Error("Output folder must be relative to YTDForge and cannot contain '..'.");
  const dest=path.resolve(ROOT,raw);
  if(dest===path.dirname(dest)||dest===ROOT||!DESKTOP&&!dest.startsWith(ROOT+path.sep))throw new Error("Choose a folder inside YTDForge, such as downloads.");
  if([DATA,JOBS,TOOLS,PUBLIC,LOGS,STAGING,path.join(ROOT,"media-data"),path.join(ROOT,"network-media-data"),path.join(ROOT,"network-media-output"),path.join(ROOT,"network-data"),path.join(ROOT,"network-jobs"),path.join(ROOT,"network-logs"),path.join(ROOT,"data"),path.join(ROOT,"jobs"),path.join(ROOT,"logs"),...(DESKTOP?["electron-profile","cache","desktop","node_modules","dist","tests"].map(d=>path.join(ROOT,d)):[])].some(d=>dest===d||dest.startsWith(d+path.sep)||d.startsWith(dest+path.sep)))throw new Error("Choose a dedicated download folder.");
  // Refuse existing symlinks to prevent redirection outside the project.
  for(let p=dest;p!==ROOT&&p!==path.dirname(p);p=path.dirname(p)){if(fs.existsSync(p)&&fs.lstatSync(p).isSymbolicLink())throw new Error("Output path cannot contain symbolic links.");}
  return dest;
}
const simpleFlags=new Set(["--embed-thumbnail","--add-metadata","--embed-metadata","--write-thumbnail","--write-description","--write-info-json","--write-subs","--write-auto-subs","--embed-subs","--no-mtime","--no-overwrites","--no-continue","--restrict-filenames","--windows-filenames","--no-part","--write-all-thumbnails"]);
const valueFlags=new Set(["--sub-langs","--sub-format","--limit-rate","--retries","--fragment-retries","--sleep-interval","--max-sleep-interval","--audio-quality","--concurrent-fragments"]);
function extraArgs(value){
  const s=String(value||"").trim();if(!s)return [];
  const parts=s.match(/"[^"]*"|'[^']*'|[^\s"']+/g)||[];
  const result=[];
  // Only known non-executable options; no arbitrary commands, output overrides or URL injection.
  for(let i=0;i<parts.length;i++){
    const flag=parts[i];if(simpleFlags.has(flag)){result.push(flag);continue;}
    if(valueFlags.has(flag)){
      const val=(parts[++i]||"").replace(/^(['"])(.*)\1$/,"$2");
      if(!val||val.startsWith("-")||/[\x00-\x1f]/.test(val))throw new Error("Missing value for "+flag);
      result.push(flag,val);continue;
    }
    throw new Error("Unsupported advanced flag: "+flag+". See README for the permitted list.");
  }
  return result;
}
const MODES=["video","video-compatible","video-1080","video-720","video-only","video-separate","audio-mp3","audio-best"];
function settingsOf(o={}){
  if(NET.enabled){if(o.extra||o.cookieMode&&o.cookieMode!=="none"||o.cookieFile)throw Error("Custom flags and server cookies are disabled in network mode.");o={mode:o.mode,metadata:!!o.metadata,subtitles:!!o.subtitles,thumbnail:!!o.thumbnail,target:o.target==="server"?"server":"client",folderPerVideo:false};}
  const s={mode:o.mode||"video",outDir:String(o.outDir||"downloads"),template:String(o.template||"%(title)s.%(ext)s").trim(),extra:String(o.extra||""),cookieMode:o.cookieMode||"none",cookieBrowser:o.cookieBrowser||"firefox",cookieFile:o.cookieMode==="file"?String(o.cookieFile||""):"",folderPerVideo:o.folderPerVideo!==false,target:NET.enabled?(o.target==="server"?"server":"client"):"local",metadata:!!o.metadata,thumbnail:!!o.thumbnail,subtitles:!!o.subtitles};
  if(!MODES.includes(s.mode))throw new Error("Invalid download mode.");
  if(!["none","browser","file"].includes(s.cookieMode))throw new Error("Invalid cookie mode.");
  if(!s.template||s.template.length>240||/[\\/\x00-\x1f]/.test(s.template)||s.template===".."||s.template==="."||s.template.includes(".."))throw new Error("Use a filename template without folder separators.");
  if(!NET.enabled)outputDir(s.outDir);extraArgs(s.extra);cookieArgs(s);
  if(s.mode==="audio-mp3"&&!tools.ffmpeg.ok)throw new Error("MP3 conversion requires FFmpeg. Install FFmpeg and refresh diagnostics, or use Audio · original quality.");
  return s;
}
function folderTemplate(s){return s.folderPerVideo?"%(title).80B [%(id)s]/"+s.template:s.template;}
function buildArgs(job,fallback=false){
  const s=job.settings,a=baseArgs(job.url,s), dest=NET.enabled?delivery.jobFolder(STAGING,job.id):outputDir(s.outDir);
  fs.mkdirSync(dest,{recursive:true});
  if(s.mode==="audio-mp3"){if(!tools.ffmpeg.ok)throw Error("MP3 conversion requires FFmpeg.");a.push("-x","--audio-format","mp3");}
  else if(s.mode==="audio-best"){a.push("-f",tools.ffmpeg.ok?"bestaudio/best":"bestaudio");if(tools.ffmpeg.ok)a.push("-x");}
  else if(s.mode==="video-only"){a.push("-f","bv");}
  else if(s.mode==="video-separate"){a.push("-f","bv,ba");}
  else {
    // The requested Format is authoritative, even for earlier saved jobs.
    // Prefer the best matching tracks when FFmpeg can combine them; if
    // unavailable, request a matching pre-combined video with sound.
    const merge=tools.ffmpeg.ok;
    let fmt;
    if(fallback||s.mode==="video-compatible")fmt=merge?"bv*[vcodec^=avc1]+ba[acodec^=mp4a]/b[vcodec^=avc1][acodec^=mp4a]":"b[vcodec^=avc1][acodec^=mp4a]";
    else if(s.mode==="video-1080")fmt=merge?"bv*[height<=1080]+ba/b[height<=1080]":"b[height<=1080]";
    else if(s.mode==="video-720")fmt=merge?"bv*[height<=720]+ba/b[height<=720]":"b[height<=720]";
    else fmt=merge?"bv*+ba/b":"b";
    a.push("-f",fmt);if(merge)a.push("--merge-output-format","mp4");
  }
  if(s.metadata&&tools.ffmpeg.ok)a.push("--embed-metadata");if(s.thumbnail&&tools.ffmpeg.ok)a.push("--embed-thumbnail");if(s.subtitles)a.push("--write-subs","--sub-langs","en.*");
  if(tools.ffmpeg.ok&&tools.ffmpeg.path!=="ffmpeg")a.push("--ffmpeg-location",tools.ffmpeg.path);
  if(NET.enabled)a.push("--max-filesize","2G");
  let outputTemplate=NET.enabled?"%(title).140B [%(id)s].%(ext)s":folderTemplate(s);
  if(s.mode==="video-separate"&&!outputTemplate.includes("%(format_id)"))outputTemplate=outputTemplate.endsWith(".%(ext)s")?outputTemplate.slice(0,-8)+" [%(format_id)s].%(ext)s":outputTemplate+" [%(format_id)s].%(ext)s";
  a.push("--print","after_move:"+downloadOrder.PREFIX+"%(filepath)j","--no-quiet","--no-simulate","--progress");
  a.push("--playlist-items","1","--newline","--windows-filenames","--no-overwrites","--continue","-P",dest,"-o",outputTemplate,...extraArgs(s.extra),"--",job.url);
  return a;
}
function classify(text){
  if(/drm.protected|widevine/i.test(text))return "DRM-protected media cannot be downloaded.";
  if(/sign in|confirm your age|members.only|cookies database/i.test(text))return "Login or browser cookies may be required. Verify your cookie settings.";
  if(/precondition check failed|no supported javascript runtime|no such option/i.test(text))return "Downloader or JavaScript runtime needs attention. Check tools in Diagnostics.";
  if(/requested format is not available/i.test(text))return "Requested format is unavailable.";
  if(/ffmpeg/i.test(text)&&/not found|not installed/i.test(text))return "FFmpeg is missing; install it and refresh diagnostics.";
  return "Download failed. Review the job log.";
}
function logPath(id){return path.join(JOBS,id,"job.log");}
function append(job,line){
  try{fs.appendFileSync(logPath(job.id),line+"\n",{mode:0o600});}catch(e){appLog("Job log: "+cleanErr(e));}
}
function progress(job,line){
  const m=line.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
  if(m){job.progress=Math.min(100,Number(m[1]));job.phase="Downloading";job.speed=line.match(/\bat\s+(\S+)/)?.[1]||"";job.eta=line.match(/\bETA\s+(\S+)/)?.[1]||"";}
  else if(/\[(Merger|ExtractAudio|VideoRemuxer|EmbedThumbnail|Metadata|Fixup)/.test(line)){job.phase="Post-processing";job.speed="";job.eta="";}
}
function stopProcess(proc){
  if(!proc?.pid)return;
  if(WIN){const p=spawn("taskkill",["/PID",String(proc.pid),"/T","/F"],{windowsHide:true,stdio:"ignore"});p.on("error",()=>{try{proc.kill()}catch{}});}
  else {try{process.kill(-proc.pid,"SIGTERM")}catch{try{proc.kill()}catch{}}
    const timer=setTimeout(()=>{if(proc.exitCode===null&&proc.signalCode===null)try{process.kill(-proc.pid,"SIGKILL")}catch{}},1200);timer.unref();}
}
function finish(job,status,error=""){
  active.delete(job.id);job.status=status;job.error=error;job.ended=stamp();job.phase="";job.speed="";job.eta="";if(status==="completed")job.progress=100;
  append(job,"["+stamp()+"] "+status+(error?": "+error:""));save();schedule();
}
function totalStagedBytes(){
  let bytes=0;
  if(!fs.existsSync(STAGING))return 0;
  for(const entry of fs.readdirSync(STAGING,{withFileTypes:true})){
    if(!entry.isDirectory()||entry.isSymbolicLink())continue;
    const dir=delivery.jobFolder(STAGING,entry.name);
    for(const f of fs.readdirSync(dir,{withFileTypes:true}))if(f.isFile()&&!f.isSymbolicLink())bytes+=fs.statSync(path.join(dir,f.name)).size;
  }
  return bytes;
}
const NET_STORAGE_LIMIT=10*1024**3,NET_JOB_LIMIT=2*1024**3;
function run(job,fallback=false){
  let args,jobOutput;try{args=buildArgs(job,fallback);jobOutput=NET.enabled?delivery.jobFolder(STAGING,job.id):outputDir(job.settings.outDir);}catch(e){return finish(job,"failed",cleanErr(e));}
  const control=active.get(job.id);if(!control||control.cancelled)return finish(job,"cancelled","");
  job.outputFiles=[];
  job.phase=fallback?"Retrying compatibility format":"Extracting media";
  append(job,"["+stamp()+"] "+job.phase);
  if(!tools.ffmpeg.ok){
    if(["video","video-compatible","video-1080","video-720"].includes(job.settings.mode))append(job,"FFmpeg unavailable: requesting a pre-combined video/audio format matching the selected quality; highest separate-track qualities may be unavailable.");
    if(job.settings.metadata||job.settings.thumbnail)append(job,"FFmpeg unavailable: requested metadata/thumbnail embedding skipped.");
  }
  const proc=spawn(tools.path,args,{cwd:ROOT,windowsHide:true,detached:!WIN,env:childEnv});control.proc=proc;
  let recent="", settled=false, guardError="", resourceTimer;
  if(NET.enabled){
    const began=Date.now();resourceTimer=setInterval(()=>{
      try{
        const dir=delivery.jobFolder(STAGING,job.id);
        const size=fs.readdirSync(dir,{withFileTypes:true}).filter(f=>f.isFile()&&!f.isSymbolicLink()).reduce((n,f)=>n+fs.statSync(path.join(dir,f.name)).size,0);
        if(size>NET_JOB_LIMIT)guardError="Remote job exceeded the 2 GiB staging limit.";
        else if(totalStagedBytes()>NET_STORAGE_LIMIT)guardError="Shared network storage exceeded 10 GiB. Ask the server operator to clean up.";
        else if(Date.now()-began>60*60*1000)guardError="Remote download exceeded one hour.";
        if(guardError)stopProcess(proc);
      }catch(e){guardError="Remote storage check failed: "+cleanErr(e);stopProcess(proc);}
    },3000);resourceTimer.unref();
  }
  function collect(stream,prefix){
    const decoder=new StringDecoder("utf8");let buf="";
    function line(s){if(!s)return;const final=downloadOrder.marker(s);if(final)downloadOrder.record(job,final,jobOutput);append(job,prefix+s);recent=(recent+"\n"+s).slice(-60000);progress(job,s);}
    stream.on("data",chunk=>{buf+=decoder.write(chunk);const lines=buf.split(/\r?\n|\r/);buf=lines.pop();for(const s of lines)line(s);if(buf.length>64000){line(buf);buf="";}});
    stream.on("end",()=>{buf+=decoder.end();line(buf);});
  }
  collect(proc.stdout,"");collect(proc.stderr,"[stderr] ");
  proc.once("error",e=>{if(settled)return;settled=true;clearInterval(resourceTimer);finish(job,control.cancelled?"cancelled":"failed",cleanErr(e));});
  proc.once("close",code=>{
    if(settled)return;settled=true;clearInterval(resourceTimer);
    if(closing)return finish(job,"interrupted","Application closed during download; retry to resume partial files.");
    if(control.cancelled)return finish(job,"cancelled","");
    if(guardError)return finish(job,"failed",guardError);
    if(code===0){if(NET.enabled){try{const completed=delivery.files(STAGING,job.id);if(!completed.length)return finish(job,"failed","No deliverable file was produced (size limit or unavailable media).");if(completed.reduce((sum,f)=>sum+f.size,0)>NET_JOB_LIMIT||totalStagedBytes()>NET_STORAGE_LIMIT)return finish(job,"failed","Remote delivery storage limit exceeded. Ask the operator to remove unneeded files.");}catch(e){return finish(job,"failed",cleanErr(e));}}return finish(job,"completed");}
    // Only retry a genuine selected-format failure, not authentication, DRM, network, or cancellation.
    if(!fallback&&job.settings.mode==="video"&&/requested format is not available/i.test(recent)){
      append(job,"Retrying using H.264 + AAC compatibility format.");return run(job,true);
    }
    finish(job,"failed",classify(recent)+" (exit "+code+")");
  });
}
function schedule(){
  if(paused||updating||closing||storageError||!tools.ok)return;
  while(active.size<concurrency){
    const job=jobs.find(j=>j.status==="queued");if(!job)break;
    job.status="running";job.started=stamp();job.ended=null;job.error="";job.progress=0;job.phase="Starting";active.set(job.id,{proc:null,cancelled:false});save();
    if(storageError){active.delete(job.id);job.status="queued";break;}
    run(job);
  }
}
function createJob(item,s){
  const job={id:crypto.randomUUID(),url:urlValue(item.url),title:String(item.title||item.url).slice(0,500),settings:s,status:"queued",progress:0,phase:"",speed:"",eta:"",created:stamp(),started:null,ended:null,error:""};
  return job;
}
function publicJob(j){const {settings,outputFiles,...rest}=j;return {...rest,mode:settings.mode,outDir:NET.enabled?"Server delivery storage":settings.outDir,target:settings.target||"local"};}
function cancel(job){if(job.status==="queued"){job.status="cancelled";job.ended=stamp();append(job,"Cancelled before starting.");}
  else if(active.has(job.id)){const c=active.get(job.id);c.cancelled=true;job.status="stopping";stopProcess(c.proc);}}
let siteCache=null;
function supportedSites(refresh=false){
  if(!tools.ok)throw Error("yt-dlp is not available. Run tool setup.");
  const cacheKey=tools.path+"|"+tools.version;
  if(!refresh&&siteCache?.key===cacheKey)return siteCache.value;
  const list=probe(tools.path,["--ignore-config","--list-extractors"]);
  if(!list.ok)throw Error("Unable to read yt-dlp extractor list.");
  const desc=probe(tools.path,["--ignore-config","--extractor-descriptions"]);
  const lines=desc.ok?desc.text.split(/\r?\n/):[];
  const names=list.text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const sites=names.filter(n=>!NET.enabled||/^youtube(?::tab)?$/i.test(n)).map(name=>({name,description:(lines.find(x=>x.startsWith(name+": "))||"").slice(name.length+2)}));
  const value={version:tools.version,network:NET.enabled,sites,count:sites.length};siteCache={key:cacheKey,value};return value;
}
function duplicateKey(j){
  const u=new URL(j.url);
  if(isYT(j.url)){
    const parts=u.pathname.split("/").filter(Boolean);
    const id=u.hostname==="youtu.be"?parts[0]:u.searchParams.get("v")||(["shorts","embed","live","v"].includes(parts[0])?parts[1]:null);
    if(id&&/^[\w-]{11}$/.test(id))return "youtube:"+id+"|"+j.settings.mode;
  }
  u.hash="";for(const k of [...u.searchParams.keys()])if(/^utm_/i.test(k)||["fbclid","gclid"].includes(k))u.searchParams.delete(k);
  u.searchParams.sort();return u.href+"|"+j.settings.mode;
}
function runProbe(args){
  if(!tools.ok)return Promise.reject(new Error("yt-dlp not found. Run tool setup."));
  if(pendingProbes>=3)return Promise.reject(new Error("Too many metadata requests. Try again shortly."));
  pendingProbes++;
  return new Promise((resolve,reject)=>{
    const p=spawn(tools.path,args,{cwd:ROOT,windowsHide:true,detached:!WIN,env:childEnv});let out="",err="",done=false;
    const complete=(error,value)=>{if(done)return;done=true;pendingProbes--;clearTimeout(timer);error?reject(error):resolve(value);};
    const timer=setTimeout(()=>{stopProcess(p);complete(new Error("Metadata request timed out."));},90000);
    p.stdout.on("data",b=>{out+=b.toString();if(out.length>16*1024*1024){stopProcess(p);complete(new Error("Metadata result too large."));}});
    p.stderr.on("data",b=>{err=(err+b.toString()).slice(-8000);});
    p.on("error",e=>complete(e));p.on("close",code=>{if(code!==0)return complete(new Error(classify(err)+" "+err.slice(-600)));try{complete(null,JSON.parse(out));}catch{complete(new Error("Invalid metadata response."));}});
  });
}
function startUpdate(repair=false){
  if(updating||active.size||pendingProbes||media.busy())throw new Error("Wait for active download and Media Tools jobs to finish before updating.");
  const fd=fs.openSync(toolLog,"a");
  paused=true;updating=true;updateMessage="Checking managed tools…";
  fs.writeSync(fd,"\n["+stamp()+"] Tool update\n");
  const p=spawn(process.execPath,[path.join(APP,"bootstrap-tools.js"),repair?"--repair":"--update"],{cwd:ROOT,windowsHide:true,detached:!WIN,stdio:["ignore",fd,fd]});updateChild=p;fs.closeSync(fd);
  let settled=false;const done=(message)=>{if(settled)return;settled=true;updating=false;updateChild=null;updateMessage=message;if(!closing)refreshTools();appLog(message);};
  p.on("error",e=>done(cleanErr(e)));p.on("close",code=>done(code===0?"Tool check complete.":"Tool update failed; see tool log."));
}
function tail(file,limit=120000){
  if(!fs.existsSync(file))return "";const fd=fs.openSync(file,"r");try{const size=fs.fstatSync(fd).size,n=Math.min(size,limit),buf=Buffer.alloc(n);fs.readSync(fd,buf,0,n,size-n);return (size>limit?"[Showing latest log output; download full log for complete record.]\n":"")+buf.toString("utf8");}finally{fs.closeSync(fd);}
}
function json(res,data,status=200){res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});res.end(JSON.stringify(data));}
function readBody(req){return new Promise((resolve,reject)=>{let buf="";req.on("data",b=>{buf+=b.toString();if(buf.length>2*1024*1024){reject(new Error("Request too large"));req.destroy();}});req.on("end",()=>{try{resolve(JSON.parse(buf||"{}"));}catch{reject(new Error("Invalid JSON"));}});req.on("error",reject);});}
const staticFiles={"/":"index.html","/index.html":"index.html","/styles.css":"styles.css","/app.js":"app.js","/icon.svg":"icon.svg","/media.js":"media.js","/manual.js":"manual.js","/manual/manifest.json":"manual/manifest.json","/manual/YTDForge-User-Manual.pdf":"manual/YTDForge-User-Manual.pdf",...Object.fromEntries(Array.from({length:27},(_,i)=>{const name="page-"+String(i+1).padStart(2,"0")+".png";return ["/manual/"+name,"manual/"+name];}))};
const handler=async(req,res)=>{
  try{
    if(!authorize(req,res))return;
    if(NET.enabled&&NET.tls)res.setHeader("Strict-Transport-Security","max-age=31536000");
    const u=new URL(req.url,NET.origins[0]),route=u.pathname;
    const previewMatch=route.match(/^\/api\/media\/preview\/([a-f0-9]{48})$/);
    if(previewMatch&&["GET","HEAD"].includes(req.method))return media.servePreview(req,res,previewMatch[1]);
    if(req.method==="GET"&&route==="/api/sites")return json(res,{ok:true,...supportedSites(u.searchParams.has("refresh"))});
    const mediaMatch=route.match(/^\/api\/media\/job\/([a-f0-9-]+)\/(log|files)(?:\/([A-Za-z0-9_-]+))?$/i);
    if(mediaMatch&&["GET","HEAD"].includes(req.method)){
      const [,id,type,fid]=mediaMatch;
      if(type==="log"&&!fid)return json(res,{ok:true,log:media.logText(id)});
      if(type==="files"&&fid){if(media.transfer(req,res,id,fid))return;return json(res,{ok:false,error:"File not available."},404);}
      if(type==="files")return json(res,{ok:true,files:media.outputs(id)});
    }
    if(req.method==="GET"&&route==="/api/media/state")return json(res,{ok:true,...media.state()});
    const matchFiles=route.match(/^\/api\/job\/([a-f0-9-]+)\/files(?:\/([A-Za-z0-9_-]+))?$/i);
    if(NET.enabled&&matchFiles&&["GET","HEAD"].includes(req.method)){
      const job=jobs.find(j=>j.id===matchFiles[1]&&j.status==="completed");
      if(!job)return json(res,{ok:false,error:"Completed job not found."},404);
      if(matchFiles[2])return delivery.transfer(req,res,STAGING,job.id,matchFiles[2]);
      return json(res,{ok:true,files:delivery.files(STAGING,job.id)});
    }
    if(req.method==="GET"&&staticFiles[route]){
      const file=staticFiles[route],type=file.endsWith(".pdf")?"application/pdf":file.endsWith(".png")?"image/png":file.endsWith(".json")?"application/json":file.endsWith(".css")?"text/css":file.endsWith(".js")?"text/javascript":file.endsWith(".svg")?"image/svg+xml":"text/html";
      const body=fs.readFileSync(path.join(PUBLIC,file)),headers={"Content-Type":type+(type.startsWith("text/")||type==="application/json"||type==="image/svg+xml"?"; charset=utf-8":""),"Content-Length":body.length};
      if(type==="application/pdf")headers["Content-Disposition"]='attachment; filename="YTDForge-1.1.0-User-Manual.pdf"';
      res.writeHead(200,{...headers,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'"});return res.end(body);
    }
    if(req.method==="GET"&&route==="/api/state")return json(res,{ok:true,token,version:VERSION,instance:DESKTOP?process.env.YTDFORGE_INSTANCE||null:null,edition:DESKTOP?"desktop":"web",network:NET.enabled,desktop:DESKTOP,mediaBusy:media.busy(),paused,concurrency,updating,updateMessage,storageError:NET.enabled&&storageError?"Server queue storage error. Ask the operator.":storageError,tools:NET.enabled?{ok:tools.ok,version:tools.version,ffmpeg:{ok:tools.ffmpeg.ok,version:tools.ffmpeg.version},ffprobe:{ok:tools.ffprobe.ok,version:tools.ffprobe.version},runtime:tools.runtime?{name:tools.runtime.name,version:tools.runtime.version}:null,warnings:tools.warnings}:tools,jobs:jobs.map(publicJob)});
    if(req.method==="GET"&&route==="/api/diagnostics"&&NET.enabled)return json(res,{ok:false,error:"Diagnostics are available on the server console only."},403);
    if(req.method==="GET"&&route==="/api/diagnostics")return json(res,{ok:true,version:VERSION,tools,root:ROOT,port:PORT,storageError,active:active.size,updating,updateMessage,appLog:tail(path.join(LOGS,"application.log"),30000),toolLog:tail(toolLog,50000)||tail(path.join(LOGS,"launcher.log"),50000)});
    const match=route.match(/^\/api\/job\/([a-f0-9-]+)\/log$/i);
    if(req.method==="GET"&&match){const job=jobs.find(j=>j.id===match[1]);if(!job)return json(res,{ok:false,error:"No such job"},404);
      if(u.searchParams.has("download")){res.writeHead(200,{"Content-Type":"text/plain; charset=utf-8","Content-Disposition":'attachment; filename="YTDForge-'+job.id+'.log"',"X-Content-Type-Options":"nosniff"});if(fs.existsSync(logPath(job.id)))return fs.createReadStream(logPath(job.id)).pipe(res);return res.end("");}
      return json(res,{ok:true,log:tail(logPath(job.id))});}
    if(req.method!=="POST")return json(res,{ok:false,error:"Not found"},404);
    if(req.headers["x-ytdforge-token"]!==token||!String(req.headers["content-type"]||"").startsWith("application/json"))return json(res,{ok:false,error:"Invalid request token"},403);
    if(NET.enabled&&["/api/open","/api/tools/update","/api/tools/refresh","/api/shutdown"].includes(route))return json(res,{ok:false,error:"Server administration is disabled remotely."},403);
    const b=await readBody(req);
    if(route==="/api/media/download-order"){
      if(storageError)throw Error(storageError);
      const ordered=downloadOrder.orderedDownloads({jobs,folder:b.dir,resolveFolder:outputDir,logFor:j=>tail(logPath(j.id),2*1024*1024),network:NET.enabled,remoteFiles:j=>delivery.files(STAGING,j.id)});
      return json(res,{ok:true,...ordered});
    }
    if(route==="/api/media/list")return json(res,{ok:true,...media.list(b.dir,b.recursive===true)});
    if(route==="/api/media/inspect"){if(updating)throw Error("Tools are updating.");return json(res,{ok:true,info:await media.inspect(b.ref)});}
    if(route==="/api/media/preview")return json(res,{ok:true,...media.preview(b.ref)});
    if(route==="/api/media/batch"){if(updating)throw Error("Tools are updating.");return json(res,{ok:true,...media.batch(b)});}
    if(route==="/api/media/start"){if(updating)throw Error("Tools are updating.");return json(res,{ok:true,...media.start(b)});}
    if(route==="/api/media/cancel")return json(res,{ok:true,...media.cancel(b.id)});
    if(route==="/api/media/open")return json(res,{ok:true,...await media.open(b.id)});
    if(storageError&&["/api/submit","/api/control","/api/retry"].includes(route))throw new Error(storageError);
    if(route==="/api/submit"){
      if(updating)throw new Error("Tool update in progress.");
      if(!tools.ok)throw new Error("yt-dlp missing. Run tool setup from Diagnostics.");
      const s=settingsOf(b.settings),items=b.items;if(!Array.isArray(items)||!items.length||items.length>500)throw new Error("Submit between 1 and 500 URLs.");
      if(NET.enabled&&(items.length>100||jobs.filter(j=>["queued","running","stopping"].includes(j.status)).length+items.length>100))throw Error("Network queue is limited to 100 active and waiting items.");
      if(NET.enabled&&totalStagedBytes()>=NET_STORAGE_LIMIT)throw Error("Network storage limit reached. Ask the operator to free space.");
      let fresh=items.map(i=>createJob(i,s)),skipped=0;
      if(b.skipDuplicates===true){const seen=new Set(jobs.filter(j=>["queued","running","stopping","completed"].includes(j.status)).map(duplicateKey));fresh=fresh.filter(j=>{const key=duplicateKey(j);if(seen.has(key)){skipped++;return false;}seen.add(key);return true;});}for(const j of fresh)fs.mkdirSync(path.join(JOBS,j.id),{recursive:true});
      jobs.push(...fresh);concurrency=Math.max(1,Math.min(NET.enabled?3:8,Math.floor(Number(b.concurrency)||concurrency)));save();if(!storageError&&fresh.length&&b.start!==false){paused=false;schedule();}
      return json(res,{ok:!storageError,error:storageError,ids:fresh.map(j=>j.id),skipped});
    }
    if(route==="/api/control"){
      if(b.action==="pause")paused=true;
      else if(b.action==="resume"){if(updating)throw new Error("Tool update in progress.");paused=false;schedule();}
      else if(b.action==="stop"){paused=true;for(const j of jobs)if(active.has(j.id))cancel(j);}
      else if(b.action==="clear-finished"||b.action==="restore-finished"){
        if(NET.enabled)throw Error("Use the browser's activity view controls in network mode.");
        for(const j of jobs)if(["completed","failed","cancelled","interrupted"].includes(j.status)){
          if(b.action==="clear-finished")j.archived=true;else delete j.archived;
        }
      }
      else if(b.action==="cancel-queued"){paused=true;for(const j of jobs)if(j.status==="queued")cancel(j);}
      else if(b.action==="concurrency"){concurrency=Math.max(1,Math.min(NET.enabled?3:8,Math.floor(Number(b.value)||3)));schedule();}
      else if(b.action==="cancel"){const j=jobs.find(j=>j.id===b.id);if(!j)throw new Error("Job not found.");cancel(j);}
      else throw new Error("Unknown queue control.");
      save();return json(res,{ok:!storageError,error:storageError});
    }
    if(route==="/api/retry"){
      const j=jobs.find(j=>j.id===b.id);if(!j||!["failed","cancelled","interrupted"].includes(j.status))throw new Error("Only unsuccessful jobs can be retried.");
      settingsOf(j.settings);if(NET.enabled&&jobs.filter(x=>["queued","running","stopping"].includes(x.status)).length>=100)throw Error("Network queue is full.");delete j.archived;j.status="queued";j.progress=0;j.error="";j.ended=null;append(j,"\n["+stamp()+"] Retry queued");save();if(!storageError)schedule();return json(res,{ok:!storageError,error:storageError});
    }
    if(route==="/api/info"||route==="/api/expand"){
      if(updating)throw new Error("Tool update in progress.");
      const url=urlValue(b.url),a=baseArgs(url,b.settings||{});
      if(route==="/api/info"){
        const m=await runProbe([...a,"--skip-download","--dump-single-json","--no-warnings","--",url]);return json(res,{ok:true,title:m.title||url,uploader:m.uploader||m.channel||"",duration:m.duration_string||m.duration||"",extractor:m.extractor_key||m.extractor||"",webpage_url:m.webpage_url||url,formats:(Array.isArray(m.formats)?m.formats:[]).slice(0,2000).map(f=>({id:f.format_id,ext:f.ext,resolution:f.resolution,width:f.width,height:f.height,fps:f.fps,vcodec:f.vcodec,acodec:f.acodec,size:f.filesize||f.filesize_approx||null,estimated:!f.filesize&&!!f.filesize_approx,drm:!!f.has_drm,note:f.format_note}))});
      }
      const m=await runProbe([...a.filter(x=>x!=="--no-playlist"),"--yes-playlist","--flat-playlist","--playlist-end","501","--skip-download","--dump-single-json","--no-warnings","--",url]);
      const entries=Array.isArray(m.entries)?m.entries:[m];
      const items=entries.slice(0,500).flatMap(e=>{
        if(!e)return [];let v=e.webpage_url||e.url;if(v&&!/^https?:\/\//i.test(v)&&isYT(url)&&/^[\w-]{11}$/.test(e.id||v))v="https://www.youtube.com/watch?v="+(e.id||v);
        try{return [{url:urlValue(v),title:e.title||v}];}catch{return [];}
      });return json(res,{ok:true,items,truncated:entries.length>500,skipped:Math.min(entries.length,500)-items.length});
    }
    if(route==="/api/open"){try{const dest=outputDir(b.outDir);if(DESKTOP){fs.mkdirSync(dest,{recursive:true});return json(res,{ok:true,nativePath:dest});}await openFolder(dest);return json(res,{ok:true});}catch(e){appLog("Open folder failed: "+cleanErr(e));throw e;}}
    if(route==="/api/tools/update"){startUpdate(b.repair===true);return json(res,{ok:true});}
    if(route==="/api/tools/refresh"){if(active.size||updating||pendingProbes||media.busy())throw new Error("Wait until jobs finish.");refreshTools();return json(res,{ok:true});}
    if(route==="/api/shutdown"){if(active.size||updating||pendingProbes||media.busy())throw new Error("Stop active downloads and Media Tools jobs and wait for tool checks before closing.");json(res,{ok:true});setTimeout(()=>server.close(()=>process.exit(0)),250);return;}
    return json(res,{ok:false,error:"Not found"},404);
  }catch(e){if(!res.headersSent)json(res,{ok:false,error:cleanErr(e)},400);else res.end();}
};
const server=NET.tls?https.createServer({cert:fs.readFileSync(NET.cert),key:fs.readFileSync(NET.key)},handler):http.createServer(handler);
server.on("error",e=>{appLog(e.code==="EADDRINUSE"?"Port "+PORT+" is already in use. Close the other app or set PORT to a different number.":cleanErr(e));process.exitCode=1;});
server.listen(PORT,NET.bind,()=>appLog("YTDForge "+VERSION+" listening at "+(NET.enabled?NET.origin:"http://127.0.0.1:"+PORT)+(NET.enabled?" (authenticated network mode)":"")));
function shutdown(){if(closing)return;closing=true;paused=true;media.stop();if(updateChild)stopProcess(updateChild);for(const j of jobs)if(active.has(j.id)){cancel(j);}save();server.close();setTimeout(()=>process.exit(0),2000).unref();}
process.on("SIGINT",shutdown);process.on("SIGTERM",shutdown);
