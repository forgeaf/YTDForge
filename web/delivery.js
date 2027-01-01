"use strict";
const fs=require("node:fs"),path=require("node:path");
const {pipeline}=require("node:stream");
const mediaExtensions=new Set([".mp4",".mkv",".webm",".mov",".avi",".m4v",".mp3",".m4a",".opus",".ogg",".wav",".flac",".aac",".srt",".vtt",".ass",".jpg",".jpeg",".png",".webp",".json",".description",".mka",".weba",".oga",".aiff",".alac",".wma",".ac3",".eac3",".mp2",".m2ts",".ts",".3gp",".flv"]);
const validId=id=>typeof id==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id);
function jobFolder(root,id){
  if(!validId(id))throw Error("Invalid job ID.");
  const dir=path.join(root,id);
  if(fs.existsSync(root)&&fs.lstatSync(root).isSymbolicLink()||fs.existsSync(dir)&&fs.lstatSync(dir).isSymbolicLink())throw Error("Delivery folder cannot be a symbolic link.");
  return dir;
}
function files(root,id){
  const dir=jobFolder(root,id);
  if(!fs.existsSync(dir))return [];
  const result=[];
  // Network jobs have a flat, server-chosen template. No arbitrary subdirectories.
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
    if(!entry.isFile()||entry.isSymbolicLink()||!mediaExtensions.has(path.extname(entry.name).toLowerCase()))continue;
    const p=path.join(dir,entry.name);const stat=fs.lstatSync(p);if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1)continue;
    result.push({id:Buffer.from(entry.name,"utf8").toString("base64url"),name:entry.name,size:stat.size});
  }
  return result.sort((a,b)=>a.name.localeCompare(b.name));
}
function transfer(req,res,root,jobId,fileId){
  const file=files(root,jobId).find(f=>f.id===fileId);
  if(!file){res.writeHead(404,{"Content-Type":"text/plain"});return res.end("File not available.");}
  const dest=path.join(jobFolder(root,jobId),file.name);
  let fd;
  try {
    fd=fs.openSync(dest,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
    const stat=fs.fstatSync(fd);
    if(!stat.isFile()||stat.nlink!==1||stat.size!==file.size)throw Error("File changed.");
    let start=0,end=stat.size-1,status=200;
    const headers={"Content-Type":"application/octet-stream","Content-Disposition":"attachment; filename=\""+file.name.replace(/[^\x20-\x7e]|["\\]/g,"_")+"\"; filename*=UTF-8''"+encodeURIComponent(file.name).replace(/['()*]/g,c=>"%"+c.charCodeAt(0).toString(16)),"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Accept-Ranges":"bytes"};
    if(req.headers.range){
      const match=String(req.headers.range).match(/^bytes=(\d*)-(\d*)$/);
      if(!match||(!match[1]&&!match[2])||stat.size===0){fs.closeSync(fd);res.writeHead(416,{"Content-Range":"bytes */"+stat.size});return res.end();}
      if(!match[1]){const n=Number(match[2]);start=Math.max(0,stat.size-n);}
      else{start=Number(match[1]);if(match[2])end=Math.min(end,Number(match[2]));}
      if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=stat.size){fs.closeSync(fd);res.writeHead(416,{"Content-Range":"bytes */"+stat.size});return res.end();}
      status=206;headers["Content-Range"]="bytes "+start+"-"+end+"/"+stat.size;
    }
    headers["Content-Length"]=stat.size?end-start+1:0;res.writeHead(status,headers);
    if(req.method==="HEAD"||stat.size===0){fs.closeSync(fd);return res.end();}
    const stream=fs.createReadStream(dest,{fd,autoClose:true,start,end});fd=undefined;pipeline(stream,res,()=>{});
  }catch(e){if(fd!==undefined)try{fs.closeSync(fd)}catch{};if(!res.headersSent)res.writeHead(404);res.end();}
}
module.exports={jobFolder,files,transfer};
