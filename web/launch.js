"use strict";
const fs=require("node:fs"),path=require("node:path"),http=require("node:http"),net=require("node:net");
const {spawn}=require("node:child_process");
const root=__dirname,port=Number(process.env.PORT||3500),url="http://127.0.0.1:"+port, logs=path.join(root,"logs");
if(!Number.isInteger(port)||port<1||port>65535){console.error("PORT must be between 1 and 65535.");process.exit(1);}
fs.mkdirSync(logs,{recursive:true});
const logfile=fs.createWriteStream(path.join(logs,"launcher.log"),{flags:"a"});
logfile.on("error",e=>console.error("Launcher log unavailable:",e.message));
const log=s=>{process.stdout.write(s+"\n");if(!logfile.writableEnded&&!logfile.destroyed)logfile.write("["+new Date().toISOString()+"] "+s+"\n");};
function available(){return new Promise(resolve=>{const s=net.createServer();s.once("error",()=>resolve(false));s.listen(port,"127.0.0.1",()=>s.close(()=>resolve(true)));});}
function launch(file){const env={...process.env,YTDFORGE_NETWORK:"0"};delete env.YTDFORGE_NET_PASSWORD;const p=spawn(process.execPath,[path.join(root,file)],{cwd:root,env,windowsHide:true,stdio:["inherit","pipe","pipe"]});p.stdout.on("data",b=>{process.stdout.write(b);logfile.write(b);});p.stderr.on("data",b=>{process.stderr.write(b);logfile.write(b);});return p;}
function waitReady(p){return new Promise(resolve=>{let attempts=0,done=false;const finish=v=>{if(!done){done=true;resolve(v);}};p.once("exit",()=>finish(false));const attempt=()=>{if(done)return;if(++attempts>100)return finish(false);const req=http.get(url+"/api/state",{timeout:1000},res=>{res.resume();if(res.statusCode===200)finish(true);else setTimeout(attempt,500);});req.on("timeout",()=>req.destroy());req.on("error",()=>setTimeout(attempt,500));};attempt();});}
function browser(){const win=process.platform==="win32",mac=process.platform==="darwin";const p=spawn(win?"rundll32.exe":mac?"open":"xdg-open",win?["url.dll,FileProtocolHandler",url]:[url],{windowsHide:true,detached:true,stdio:"ignore"});p.on("error",()=>log("Open your browser manually at "+url));p.unref();}
let current, stopping=false;
for(const sig of ["SIGINT","SIGTERM"])process.on(sig,()=>{stopping=true;if(current&&!current.killed)current.kill(sig);else process.exit(0);});
(async()=>{
 log("Starting YTDForge 1.0.14 · "+url);
 if(!await available()){log("Port "+port+" is already in use. Close the other app or choose another PORT.");process.exitCode=1;return;}
 if(process.env.YTDFORGE_SKIP_BOOTSTRAP!=="1"){
   current=launch("bootstrap-tools.js");const code=await new Promise(resolve=>{current.once("close",resolve);current.once("error",()=>resolve(1));});
   if(stopping){logfile.end();return;}
   if(code!==0)log("Managed tool preparation failed. Opening diagnostics so you can retry or use installed system tools.");
 }
 current=launch("server.js");current.on("error",e=>log(e.message));
 const finished=new Promise(resolve=>current.once("close",resolve));
 if(await waitReady(current)){log("Ready: "+url);if(process.env.YTDFORGE_NO_BROWSER!=="1")browser();}
 else if(current.exitCode===null&&!stopping){log("The server did not become ready. See launcher.log.");current.kill();}
 const code=await finished;log("Server stopped: "+code);process.exitCode=code||0;logfile.end();
})().catch(e=>{log(e.message);process.exitCode=1;logfile.end();});
