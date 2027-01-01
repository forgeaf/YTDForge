"use strict";
const path=require("node:path"),{spawnSync}=require("node:child_process");

// Keep bootstrap and server diagnostics on the same runtime-selection policy.
// The current yt-dlp EJS requirements are Deno 2.3+ or Node 22+.
function denoVersion(text){
  const line=String(text||"").split(/\r?\n/)[0].trim();
  const m=line.match(/^deno\s+(\d+)\.(\d+)\.(\d+)(?:\s|[-+]|$)/i);
  if(!m||Number(m[1])<2||Number(m[1])===2&&Number(m[2])<3)return null;
  return line;
}
function nodeVersion(text){
  const m=String(text||"").trim().match(/^v?(\d+)\.(\d+)\.(\d+)$/);
  return m&&Number(m[1])>=22?"v"+m.slice(1).join("."):null;
}
function selectRuntime({toolsDir,env=process.env,execPath=process.execPath,platform=process.platform,probe}={}){
  if(!toolsDir)throw Error("Runtime selection requires a tools directory.");
  const check=probe||((command,args)=>{
    const result=spawnSync(command,args,{env,encoding:"utf8",windowsHide:true,timeout:5000,maxBuffer:64*1024});
    return {ok:result.status===0,text:(result.stdout||result.stderr||"").trim()};
  });
  const paths=platform==="win32"?path.win32:path.posix;
  const local=paths.join(toolsDir,platform==="win32"?"deno.exe":"deno");
  const candidates=[
    {name:"deno",path:env.YTDLP_DENO_PATH,source:"configured"},
    {name:"deno",path:local,source:"managed"},
    {name:"deno",path:"deno",source:"system PATH"},
    {name:"node",path:env.YTDLP_NODE_PATH,source:"configured"},
    {name:"node",path:execPath,source:"application"},
    {name:"node",path:"node",source:"system PATH"}
  ];
  const seen=new Set();
  for(const c of candidates){
    if(!c.path)continue;
    const key=c.name+"|"+(platform==="win32"?c.path.toLowerCase():c.path);
    if(seen.has(key))continue;seen.add(key);
    let result;
    try{result=check(c.path,c.name==="deno"?["--version"]:["-e","process.stdout.write(process.versions.node||'')"]);}catch{continue;}
    if(!result?.ok)continue;
    const version=c.name==="deno"?denoVersion(result.text):nodeVersion(result.text);
    if(version)return {...c,version,managed:c.name==="deno"&&c.source==="managed"};
  }
  return null;
}
module.exports={denoVersion,nodeVersion,selectRuntime};
