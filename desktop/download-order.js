"use strict";
const fs=require("node:fs"),path=require("node:path");
const VIDEO=new Set([".mp4",".mkv",".webm",".mov",".avi",".m4v",".ts",".m2ts",".flv",".3gp",".mpg",".mpeg"]);
const PREFIX="YTDFORGE_FINAL:";
const inside=(p,base)=>{const rel=path.relative(base,p);return !rel||(!path.isAbsolute(rel)&&rel!==".."&&!rel.startsWith(".."+path.sep));};
const videoName=p=>typeof p==="string"&&VIDEO.has(path.extname(p).toLowerCase())&&!path.basename(p).startsWith(".");
function marker(line){if(!line.startsWith(PREFIX))return null;try{const p=JSON.parse(line.slice(PREFIX.length));return typeof p==="string"?p:null;}catch{return null;}}
function validFile(raw,base,relative=false){
  if(!videoName(raw)||/[\x00-\x1f]/.test(raw))return null;
  try{
    const p=relative?path.resolve(base,raw):path.isAbsolute(raw)?path.normalize(raw):path.resolve(base,raw);
    if(!inside(p,base)||!fs.existsSync(p)||fs.lstatSync(p).isSymbolicLink()||!fs.statSync(p).isFile())return null;
    const real=fs.realpathSync(p),realBase=fs.realpathSync(base);
    return inside(real,realBase)?real:null;
  }catch{return null;}
}
// Older releases did not record a final filepath. Use the last attempt's
// explicit final-output log entries, not directory sorting or fuzzy titles.
function legacyCandidates(log){
  let finals=[],dest=[],post=[];
  for(let l of String(log||"").split(/\r?\n/)){
    l=l.replace(/^\[stderr\] /,"");
    if(/^\[[^\]]+\] (Extracting media|Retrying compatibility format)$/.test(l)){finals=[];dest=[];post=[];continue;}
    const f=marker(l);if(f){finals.push(f);continue;}
    let m=l.match(/^\[Merger\] Merging formats into "(.+)"$/);
    if(!m)m=l.match(/^\[MoveFiles\] Moving file ".+" to "(.+)"$/);
    if(m){post=[m[1]];continue;}
    m=l.match(/^\[download\] Destination: (.+)$/)||l.match(/^\[download\] (.+) has already been downloaded(?: and merged)?$/);
    if(m)dest.push(m[1]);
  }
  return finals.length?finals:post.length?post:dest;
}
function record(job,file,base){
  if(typeof file!=="string"||/[\x00-\x1f]/.test(file))return;
  const p=path.resolve(base,file);if(!inside(p,base))return;
  const relative=path.relative(base,p);
  if(!relative||!videoName(relative))return;
  if(!Array.isArray(job.outputFiles))job.outputFiles=[];
  if(!job.outputFiles.includes(relative))job.outputFiles.push(relative);
}
// A version upgrade can copy the portable download folder and old logs
// into a new root. Recover the exact logged suffix after the job's
// relative output folder, never just a matching basename.
function relocatedCandidates(raw,outDir,base){
  const setting=String(outDir||"downloads");
  if(path.isAbsolute(setting)||path.win32.isAbsolute(setting)||typeof raw!=="string")return [];
  const parts=setting.split(/[\\/]+/).filter(x=>x&&x!==".");
  if(!parts.length||parts.includes(".."))return [];
  const components=raw.split(/[\\/]+/).filter(Boolean),fold=process.platform==="win32"||path.win32.isAbsolute(raw)&&!path.posix.isAbsolute(raw);
  const eq=(a,b)=>fold?a.toLowerCase()===b.toLowerCase():a===b;
  const matches=[];
  for(let i=0;i+parts.length<components.length;i++){
    if(parts.every((x,j)=>eq(x,components[i+j]))){
      const remaining=components.slice(i+parts.length);
      if(remaining.includes(".."))continue;
      const f=validFile(remaining.join(path.sep),base,true);if(f)matches.push(f);
    }
  }
  return [...new Set(matches)];
}
function orderedDownloads({jobs,folder,resolveFolder,logFor,network,remoteFiles}){
  const entries=[],missing=[],used=new Set();let pending=0,unsuccessful=0,duplicate=0;
  const selected=network?null:resolveFolder(folder);
  for(const job of jobs){
    const mode=job.settings?.mode||"video";
    if(mode.startsWith("audio-"))continue;
    let base;
    if(!network){try{base=resolveFolder(job.settings?.outDir||"downloads");}catch{continue;}if(!inside(base,selected)&&!inside(selected,base))continue;}
    const inScope=network||inside(base,selected);
    if(["queued","running","stopping"].includes(job.status)){if(inScope)pending++;continue;}
    if(job.status!=="completed"){if(inScope)unsuccessful++;continue;}
    let candidates;
    if(network)candidates=remoteFiles(job).filter(f=>videoName(f.name)).map(f=>({ref:"d:"+job.id+":"+f.id,name:f.name}));
    else{
      const recorded=Array.isArray(job.outputFiles)&&job.outputFiles.length>0,paths=recorded?job.outputFiles:legacyCandidates(logFor(job));
      const unique=[...new Set(paths.flatMap(p=>{const f=validFile(p,base,recorded);return f?[f]:recorded?[]:relocatedCandidates(p,job.settings?.outDir,base);} ))];
      candidates=unique.filter(p=>inside(p,selected)).map(p=>({ref:p,name:path.relative(selected,p)}));
      if(!inScope&&!candidates.length)continue;
    }
    // A single video per job is required; sidecars or ambiguous multiple
    // video streams must be resolved manually rather than guessed.
    if(candidates.length!==1){missing.push({id:job.id,title:job.title||job.url,reason:candidates.length?"Multiple candidate videos":"Video file not found in download folder"});continue;}
    const item=candidates[0],key=process.platform==="win32"?item.ref.toLowerCase():item.ref;
    if(used.has(key)){duplicate++;continue;}used.add(key);entries.push({...item,jobId:job.id,title:job.title||job.url});
  }
  return {entries,missing,pending,unsuccessful,duplicate,dir:selected};
}
module.exports={PREFIX,marker,record,orderedDownloads,legacyCandidates};
