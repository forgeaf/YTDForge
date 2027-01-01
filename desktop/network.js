"use strict";
const crypto=require("node:crypto");
const net=require("node:net");
function config(env=process.env,port=3500){
  if(env.YTDFORGE_NETWORK!=="1")return {enabled:false,bind:"127.0.0.1",origins:["http://127.0.0.1:"+port,"http://localhost:"+port],tls:false};
  const username=env.YTDFORGE_NET_USER||"ytdforge",password=env.YTDFORGE_NET_PASSWORD||"";
  if(!/^[a-zA-Z0-9._-]{1,48}$/.test(username)||password.length<16)throw Error("Network mode requires a username and a password of at least 16 characters.");
  const bind=env.YTDFORGE_NET_BIND||"127.0.0.1";
  if(!net.isIP(bind))throw Error("YTDFORGE_NET_BIND must be an IPv4 or IPv6 address.");
  const origin=new URL(env.YTDFORGE_NET_ORIGIN||"http://127.0.0.1:"+port);
  if(!["http:","https:"].includes(origin.protocol)||origin.pathname!=="/"||origin.search||origin.hash||origin.username||origin.password)throw Error("Set YTDFORGE_NET_ORIGIN to an exact scheme, hostname and port.");
  const tls=!!(env.YTDFORGE_TLS_CERT&&env.YTDFORGE_TLS_KEY);
  if(!!env.YTDFORGE_TLS_CERT!==!!env.YTDFORGE_TLS_KEY)throw Error("Supply both TLS certificate and key.");
  if(tls&&origin.protocol!=="https:")throw Error("TLS requires an HTTPS origin.");
  if(!tls&&bind!=="127.0.0.1"&&bind!=="::1"&&env.YTDFORGE_TRUSTED_NETWORK_HTTP!=="1")throw Error("Non-loopback HTTP is disabled. Use direct TLS, a loopback HTTPS reverse proxy, or explicitly opt in for a trusted isolated LAN/VPN.");
  if(!tls&&origin.protocol==="http:"&&env.YTDFORGE_TRUSTED_NETWORK_HTTP!=="1")throw Error("Network HTTP requires explicit YTDFORGE_TRUSTED_NETWORK_HTTP=1. Use HTTPS for remote access.");
  return {enabled:true,bind,origins:[origin.origin],origin:origin.origin,tls,cert:env.YTDFORGE_TLS_CERT,key:env.YTDFORGE_TLS_KEY,user:username,password};
}
const digest=s=>crypto.createHash("sha256").update(s).digest();
function guard(cfg){
  const failed=new Map(), expected=cfg.enabled?digest(cfg.user+":"+cfg.password):null;
  return (req,res)=>{
    const origins=cfg.origins.filter(o=>new URL(o).host===req.headers.host);
    if(!origins.length||req.headers.origin&&!origins.includes(req.headers.origin)||req.headers["sec-fetch-site"]==="cross-site"){
      res.writeHead(403,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"});res.end(JSON.stringify({ok:false,error:"Invalid host or cross-origin request."}));return false;
    }
    if(!cfg.enabled)return true;
    const ip=req.socket.remoteAddress||"unknown",time=Date.now();
    for(const [k,v] of failed)if(v.until<time)failed.delete(k);
    const record=failed.get(ip);
    if(record?.count>=10){res.writeHead(429,{"Retry-After":"60","Cache-Control":"no-store"});res.end("Too many authentication attempts. Try again in one minute.");return false;}
    const raw=String(req.headers.authorization||"");let provided="";
    if(/^Basic /i.test(raw))try{provided=Buffer.from(raw.slice(6),"base64").toString("utf8");}catch{}
    if(!crypto.timingSafeEqual(digest(provided),expected)){
      if(provided&&failed.size<1000)failed.set(ip,{count:(record?.count||0)+1,until:record?.until||time+60000});
      res.writeHead(401,{"WWW-Authenticate":'Basic realm="YTDForge network", charset="UTF-8"',"Cache-Control":"no-store","Content-Type":"text/plain; charset=utf-8"});res.end("Sign in to YTDForge.");return false;
    }
    failed.delete(ip);return true;
  };
}
function youtubeUrl(raw){
  const u=new URL(raw);
  if(u.protocol!=="https:"||u.port||u.username||u.password||!["youtube.com","www.youtube.com","m.youtube.com","youtu.be"].includes(u.hostname))throw Error("Network mode accepts only HTTPS YouTube video and playlist links.");
  const id=/^[A-Za-z0-9_-]{11}$/;
  if(u.hostname==="youtu.be"){
    const video=u.pathname.slice(1);if(!id.test(video))throw Error("Invalid YouTube video link.");
    return "https://www.youtube.com/watch?v="+video;
  }
  if(u.pathname==="/watch"&&id.test(u.searchParams.get("v")||"")){
    const result=new URL("https://www.youtube.com/watch");result.searchParams.set("v",u.searchParams.get("v"));
    const list=u.searchParams.get("list");if(list&&/^[A-Za-z0-9_-]{1,100}$/.test(list))result.searchParams.set("list",list);return result.href;
  }
  if(/^\/(shorts|live)\/[A-Za-z0-9_-]{11}\/?$/.test(u.pathname))return "https://www.youtube.com/watch?v="+u.pathname.split("/")[2];
  if(u.pathname==="/playlist"&&/^[A-Za-z0-9_-]{1,100}$/.test(u.searchParams.get("list")||""))return "https://www.youtube.com/playlist?list="+u.searchParams.get("list");
  throw Error("Network mode accepts video or playlist links only; channel and other site URLs remain available in local mode.");
}
module.exports={config,guard,youtubeUrl};
