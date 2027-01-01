"use strict";
const os=require("node:os"),path=require("node:path"),crypto=require("node:crypto"),readline=require("node:readline");
const {spawn}=require("node:child_process");
const {config}=require("./network");
const port=Number(process.env.PORT||3500);
let firstIP="127.0.0.1";try{firstIP=Object.values(os.networkInterfaces()).flat().find(x=>x.family==="IPv4"&&!x.internal)?.address||firstIP;}catch{}
const rl=readline.createInterface({input:process.stdin,output:process.stdout});
const ask=question=>new Promise(resolve=>rl.question(question,answer=>resolve(answer.trim())));
let child,stopping=false;
for(const sig of ["SIGINT","SIGTERM"])process.on(sig,()=>{stopping=true;if(child)child.kill(sig);else process.exit(0);});
function run(file,env){
  return new Promise((resolve,reject)=>{child=spawn(process.execPath,[path.join(__dirname,file)],{cwd:__dirname,env,stdio:"inherit",windowsHide:true});child.once("error",reject);child.once("close",code=>{child=null;resolve(code);});});
}
(async()=>{
  const env={...process.env,YTDFORGE_NETWORK:"1"};
  if(!env.YTDFORGE_NET_ORIGIN){
    if(!process.stdin.isTTY)throw Error("Set YTDFORGE_NET_ORIGIN for unattended operation.");
    console.log("YTDForge 1.0.14 Web · network setup");
    console.log("Use private LAN/VPN only, or an HTTPS reverse proxy. Do not expose this service directly to the public Internet.");
    const origin=await ask("Browser URL [http://"+firstIP+":"+port+"]: ");
    env.YTDFORGE_NET_ORIGIN=origin||"http://"+firstIP+":"+port;
    const url=new URL(env.YTDFORGE_NET_ORIGIN);
    const bindDefault=url.protocol==="https:"&&!env.YTDFORGE_TLS_CERT?"127.0.0.1":firstIP;
    env.YTDFORGE_NET_BIND=env.YTDFORGE_NET_BIND||await ask("Bind address ["+bindDefault+"]: ")||bindDefault;
    if(url.protocol==="http:"){
      const ok=await ask("HTTP has no transport encryption. Continue only on a trusted isolated LAN/VPN? [type YES]: ");
      if(ok!=="YES")throw Error("Network startup cancelled. Configure HTTPS for remote access.");
      env.YTDFORGE_TRUSTED_NETWORK_HTTP="1";
    }
  }
  rl.close();
  if(!env.YTDFORGE_NET_PASSWORD){if(!process.stdout.isTTY)throw Error("Set YTDFORGE_NET_PASSWORD for unattended operation.");env.YTDFORGE_NET_PASSWORD=crypto.randomBytes(24).toString("base64url");console.log("One-time startup password (keep private): "+env.YTDFORGE_NET_PASSWORD);}
  const cfg=config(env,port);
  console.log("Open "+cfg.origin+" from the client computer; username: "+cfg.user);
  const bootstrapEnv={...env};delete bootstrapEnv.YTDFORGE_NET_PASSWORD;
  if(env.YTDFORGE_SKIP_BOOTSTRAP!=="1"){const result=await run("bootstrap-tools.js",bootstrapEnv);if(result!==0)console.warn("Tool setup failed. Correct tools on the host before submitting jobs.");}
  if(stopping)return;
  console.log("Starting network server; Ctrl+C stops it.");
  const result=await run("server.js",env);process.exitCode=result||0;
})().catch(e=>{rl.close();console.error(e.message);process.exitCode=1;});
