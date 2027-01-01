"use strict";
const fs=require("node:fs"),path=require("node:path");
const {spawn}=require("node:child_process");
function run(command,args,options={}){
  return new Promise((resolve,reject)=>{
    const p=spawn(command,args,{windowsHide:true,stdio:["ignore","ignore","pipe"],...options});let stderr="",settled=false;
    const finish=e=>{if(settled)return;settled=true;clearTimeout(timer);e?reject(e):resolve();};
    const timer=setTimeout(()=>{try{p.kill()}catch{}finish(Error("Folder opener timed out."));},12000);
    p.stderr?.on("data",b=>{stderr=(stderr+b.toString()).slice(-2000);});
    p.once("error",finish);p.once("exit",code=>finish(code===0?null:Error(stderr.trim()||"Folder opener exited with code "+code)));
  });
}
async function openFolder(dest){
  fs.mkdirSync(dest,{recursive:true});
  if(process.platform==="win32"){
    // Pass the path via an environment variable, not interpolated into a shell command.
    const ps=path.join(process.env.SystemRoot||"C:\\Windows","System32","WindowsPowerShell","v1.0","powershell.exe");
    await run(ps,["-NoLogo","-NoProfile","-NonInteractive","-Command","$ErrorActionPreference='Stop'; Invoke-Item -LiteralPath $env:YTDFORGE_OPEN_FOLDER"],{env:{...process.env,YTDFORGE_OPEN_FOLDER:dest},windowsHide:true});return;
  }
  // Some Linux file managers keep the opener process alive. Report an
  // immediate launch failure without killing a successfully opened desktop.
  await new Promise((resolve,reject)=>{
    const p=spawn(process.platform==="darwin"?"open":"xdg-open",[dest],{stdio:["ignore","ignore","pipe"],detached:true});
    let settled=false,stderr="";
    const done=e=>{if(settled)return;settled=true;clearTimeout(timer);p.unref();p.stderr?.unref?.();e?reject(e):resolve();};
    const timer=setTimeout(()=>done(),1200);
    p.stderr?.on("data",b=>{stderr=(stderr+b.toString()).slice(-2000);});
    p.once("error",done);p.once("exit",code=>done(code===0?null:Error(stderr.trim()||"Folder opener exited with code "+code)));
  });
}
module.exports={openFolder};
