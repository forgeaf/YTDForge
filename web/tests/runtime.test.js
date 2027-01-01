"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs"),os=require("node:os"),http=require("node:http"),crypto=require("node:crypto"),{spawnSync,spawn}=require("node:child_process");
const {denoVersion,nodeVersion,selectRuntime}=require("../runtime-tools");
const {expectedHash}=require("../bootstrap-tools");
const exe="deno-x86_64-pc-windows-msvc.zip",sum="a".repeat(64),other="b".repeat(64);
test("checksums handle Unix, bare digest and Windows Get-FileHash formats; reject ambiguous or wrong assets",()=>{
  assert.equal(expectedHash(sum+"  "+exe+"\n",exe),sum);
  assert.equal(expectedHash(sum,exe),sum);
  assert.equal(expectedHash("\uFEFFAlgorithm : SHA256\r\nHash : "+sum.toUpperCase()+"\r\nPath : C:\\build\\target\\release\\"+exe+"\r\n",exe),sum);
  assert.equal(expectedHash("Algorithm  Hash  Path\n---------  ----  ----\nSHA256  "+sum+"  C:\\build\\"+exe,exe),sum);
  assert.equal(expectedHash(sum+"  other.zip",exe),null);
  assert.equal(expectedHash("Algorithm : SHA512\nHash : "+sum+"\nPath : "+exe,exe),null);
  assert.equal(expectedHash("Algorithm : SHA256\nHash : "+sum+"\nPath : other.zip",exe),null);
  assert.equal(expectedHash(sum+"  "+exe+"\n"+other+"  "+exe,exe),null);
  assert.equal(expectedHash("Algorithm : SHA256\nHash : "+sum+"\nHash : "+other+"\nPath : "+exe,exe),null);
  assert.equal(expectedHash("Hash : "+sum,exe),null);
  assert.equal(expectedHash("Algorithm : SHA256\nHash : "+sum.slice(1)+"\nPath : "+exe,exe),null);
});
test("runtime policy rejects stale versions and verifies actual Node execution, preferring an existing supported runtime",()=>{
  assert.equal(denoVersion("deno 2.2.9\nv8 ..."),null);
  assert.equal(denoVersion("not a Deno version"),null);
  assert.equal(denoVersion("deno 2.3.0\nv8 ..."),"deno 2.3.0");
  assert.equal(nodeVersion("v20.19.0"),null);
  assert.equal(nodeVersion("24.24.0"),"v24.24.0");
  let calls=[];
  const opt={toolsDir:"C:\\YTDForge\\tools",env:{YTDLP_DENO_PATH:"old.exe"},platform:"win32",execPath:"C:\\YTDForge\\electron.exe",probe:(p,args)=>{calls.push([p,args]);return p==="old.exe"?{ok:true,text:"deno 2.2.1"}:p.endsWith("electron.exe")?{ok:true,text:"24.24.0"}:{ok:false,text:""};}};
  const runtime=selectRuntime(opt);
  assert.deepEqual(runtime,{name:"node",path:opt.execPath,source:"application",version:"v24.24.0",managed:false});
  assert.equal(calls.at(-1)[1][0],"-e");
  assert.equal(selectRuntime({...opt,probe:()=>({ok:false,text:""})}),null);
  const managed=selectRuntime({...opt,env:{},probe:(p)=>({ok:p.endsWith("deno.exe"),text:"deno 2.3.1"})});
  assert.equal(managed.managed,true);assert.equal(managed.source,"managed");
  const configured=selectRuntime({...opt,env:{YTDLP_DENO_PATH:"approved-deno.exe"},probe:p=>({ok:p==="approved-deno.exe",text:"deno 2.9.0"})});
  assert.equal(configured.source,"configured");assert.equal(configured.managed,false);
});
function runChild(args,env){
  return new Promise(resolve=>{let output="";const cp=spawn(process.execPath,args,{env,stdio:["ignore","pipe","pipe"]});for(const s of [cp.stdout,cp.stderr])s.on("data",b=>output+=b);cp.on("close",code=>resolve({code,output}));});
}
test("managed Deno installer accepts UTF-16 PowerShell checksum, validates digest and version, and preserves installed runtime on failures",{skip:process.platform!=="linux"||process.arch!=="x64",timeout:30000},async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"ytdforge-deno-")),tool=path.join(root,"fixture","deno"),tools=path.join(root,"tools"),target=path.join(tools,"deno");
  fs.mkdirSync(path.dirname(tool),{recursive:true});
  const asset="deno-x86_64-unknown-linux-gnu.zip",archive=path.join(root,asset);
  function makeArchive(version){fs.writeFileSync(tool,"#!/bin/sh\necho 'deno "+version+"'\n",{mode:0o755});assert.equal(spawnSync("zip",["-q","-j","-FS",archive,tool]).status,0);return fs.readFileSync(archive);}
  let data=makeArchive("2.8.3"),mode="valid",requests=[];
  const server=http.createServer((req,res)=>{
    requests.push(req.url);
    if(req.url===("/"+asset+".sha256sum")){
      const digest=mode==="mismatch"?"0".repeat(64):crypto.createHash("sha256").update(data).digest("hex");
      const content=mode==="wrongpath"?"Algorithm : SHA256\r\nHash : "+digest+"\r\nPath : wrong.zip":"Algorithm : SHA256\r\nHash : "+digest.toUpperCase()+"\r\nPath : C:\\build\\"+asset;
      res.end(Buffer.concat([Buffer.from([255,254]),Buffer.from(content,"utf16le")]));
    }else if(req.url==="/"+asset)res.end(data);else{res.writeHead(404);res.end();}
  });
  await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(()=>{server.close();fs.rmSync(root,{recursive:true,force:true});});
  const env={...process.env,YTDFORGE_DATA_ROOT:root,YTDL_BOOTSTRAP_DENO_BASE:"http://127.0.0.1:"+server.address().port},bootstrap=path.join(__dirname,"..","bootstrap-tools.js");
  const install=()=>runChild(["-e","require("+JSON.stringify(bootstrap)+").installDeno("+JSON.stringify(target)+").catch(e=>{console.error(e.message);process.exitCode=1})"],env);
  let result=await install();assert.equal(result.code,0,result.output);assert.equal(spawnSync(target,["--version"],{encoding:"utf8"}).stdout.trim(),"deno 2.8.3");const before=fs.readFileSync(target);
  requests=[];mode="wrongpath";result=await install();assert.equal(result.code,1);assert.equal(requests.length,1,"reject invalid checksum before downloading archive");assert.deepEqual(fs.readFileSync(target),before);
  mode="mismatch";result=await install();assert.equal(result.code,1);assert.match(result.output,/checksum mismatch/);assert.deepEqual(fs.readFileSync(target),before);
  mode="valid";fs.unlinkSync(archive);data=makeArchive("2.2.0");result=await install();assert.equal(result.code,1);assert.match(result.output,/supported version check/);assert.deepEqual(fs.readFileSync(target),before);
  assert.ok(!fs.readdirSync(tools).some(n=>n.startsWith(".deno-")));
});
test("real bootstrap reuses existing Node and never contacts the Deno archive service",{skip:process.platform!=="linux"||Number(process.versions.node.split(".")[0])<22,timeout:30000},async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"ytdforge-reuse-")),tools=path.join(root,"tools");fs.mkdirSync(tools);
  for(const name of ["ffmpeg","ffprobe","yt-dlp"])fs.writeFileSync(path.join(tools,name),"#!/bin/sh\necho 2026.12.12\n",{mode:0o755});
  let requests=0;const server=http.createServer((req,res)=>{requests++;res.writeHead(500);res.end();});
  await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(()=>{server.close();fs.rmSync(root,{recursive:true,force:true});});
  const env={...process.env,YTDFORGE_DATA_ROOT:root,PATH:"/usr/bin:/bin",YTDLP_DENO_PATH:path.join(root,"nonexistent-deno"),YTDL_BOOTSTRAP_DENO_BASE:"http://127.0.0.1:"+server.address().port,FFMPEG_PATH:path.join(tools,"ffmpeg"),FFPROBE_PATH:path.join(tools,"ffprobe")};
  const result=await runChild([path.join(__dirname,"..","bootstrap-tools.js")],env);
  assert.equal(result.code,0,result.output);assert.match(result.output,/Reusing supported (node|deno) runtime/);assert.equal(requests,0);
});
