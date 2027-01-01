"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const {spawn}=require("node:child_process");
const delivery=require("./delivery");
const allowed=new Set([".mp4",".mkv",".webm",".mov",".avi",".m4v",".ts",".m2ts",".flv",".3gp",".mpg",".mpeg",".mp3",".m4a",".wav",".flac",".ogg",".opus",".aac",".mka",".wma",".aiff",".alac",".ac3",".oga",".weba",".m4p",".mp2"]);
const formats={video:["mp4","mkv","webm","avi","mov"],audio:["mp3","m4a","wav","flac","ogg","opus"],container:["mp4","mkv","webm","avi","mov","ts"],image:["png","jpg"]};
const operations={
  join:{name:"Merge video files",min:2,max:500,kind:"video"},merge:{name:"Combine video + audio tracks",min:2,max:2,kind:"container"},
  video:{name:"Convert / compress video",min:1,max:1,kind:"video"},audio:{name:"Convert / extract audio",min:1,max:1,kind:"audio"},
  remux:{name:"Remux container (lossless)",min:1,max:1,kind:"container"},trim:{name:"Trim a clip",min:1,max:1,kind:"video"},
  mute:{name:"Remove audio",min:1,max:1,kind:"container"},track:{name:"Extract original audio track",min:1,max:1,kind:"audio"},
  frame:{name:"Extract a still frame",min:1,max:1,kind:"image"},normalize:{name:"Normalize audio",min:1,max:1,kind:"audio"}
};
const sec=n=>{if(typeof n==="string"&&n.includes(":")){const p=n.split(":").map(Number);if(p.length>3||p.some(x=>!Number.isFinite(x)||x<0))throw Error("Invalid time value.");n=p.reduce((a,b)=>a*60+b,0);}n=Number(n);if(!Number.isFinite(n)||n<0||n>864000)throw Error("Enter a valid time in seconds or HH:MM:SS.");return n;};
const samePath=(a,b)=>process.platform==="win32"?a.toLowerCase()===b.toLowerCase():a===b;
const inside=(a,b)=>{const rel=path.relative(b,a);return rel===""||!rel.startsWith(".."+path.sep)&&rel!==".."&&!path.isAbsolute(rel);};
const videoStream=p=>p.streams.find(s=>s.codec_type==="video"&&!s.disposition?.attached_pic);
const audioStream=p=>p.streams.find(s=>s.codec_type==="audio");
function videoCodec(format,quality){
  const q={high:18,balanced:23,small:28}[quality]??23;
  if(format==="webm")return ["-c:v","libvpx-vp9","-crf",String(q+8),"-b:v","0","-deadline","good","-cpu-used","4","-c:a","libopus","-b:a","128k"];
  if(format==="avi")return ["-c:v","mpeg4","-q:v",String(quality==="high"?2:quality==="small"?7:4),"-c:a","libmp3lame","-b:a","192k"];
  return ["-c:v","libx264","-preset","medium","-crf",String(q),"-pix_fmt","yuv420p","-c:a","aac","-b:a","192k"];
}
function audioCodec(format,quality){
  const bitrate=quality==="high"?"256k":quality==="small"?"96k":"192k";
  return ({mp3:["-c:a","libmp3lame","-b:a",bitrate],m4a:["-c:a","aac","-b:a",bitrate],wav:["-c:a","pcm_s16le"],flac:["-c:a","flac"],ogg:["-c:a","libvorbis","-b:a",bitrate],opus:["-c:a","libopus","-b:a",bitrate]})[format];
}
function key(p){return JSON.stringify(p.streams.filter(s=>["video","audio"].includes(s.codec_type)).map(s=>[s.codec_type,s.codec_name,s.profile,s.codec_tag_string,s.width,s.height,s.pix_fmt,s.r_frame_rate,s.time_base,s.sample_rate,s.channels,s.channel_layout,s.extradata_size,s.extradata_hash]));}
function makeMediaTools({root,network,staging,getDownloads,getTools,childEnv,log,openFolder,desktop}){
  const data=path.join(root,network?"network-media-data":"media-data"),remoteOut=path.join(root,"network-media-output"),history=path.join(data,"history.json"),logs=path.join(data,"logs");
  fs.mkdirSync(logs,{recursive:true});if(network){fs.mkdirSync(remoteOut,{recursive:true});if(fs.lstatSync(remoteOut).isSymbolicLink())throw Error("Network media output must not be a symbolic link.");}
  const protectedDirs=["tools","data","jobs","logs","network-data","network-jobs","network-logs","media-data","network-media-data","network-downloads","network-media-output","public",...(desktop?["electron-profile","cache","desktop","node_modules","dist","tests"]:[])].map(n=>path.join(root,n));
  let jobs=[],active=null,inspections=0,storageError="",batchQueue=[],batchId=null;
  const previews=new Map();
  try{if(fs.existsSync(history)){const loaded=JSON.parse(fs.readFileSync(history,"utf8"));if(!Array.isArray(loaded)||loaded.some(j=>!j||typeof j.id!=="string"||!/^[-a-f0-9]{36}$/i.test(j.id)||typeof j.output!=="string"||typeof j.status!=="string"||!Array.isArray(j.inputs)))throw Error("Invalid media history.");jobs=loaded;for(const j of jobs)if(["running","preparing","stopping","waiting"].includes(j.status)){j.status="interrupted";j.error="YTDForge closed during processing. Source files were not changed.";j.ended=new Date().toISOString();if(j.temp&&typeof j.temp==="string"&&path.dirname(j.temp)===path.dirname(j.output)&&path.basename(j.temp).startsWith(".ytdforge-"+j.id+"-"))try{fs.unlinkSync(j.temp);}catch{}}persist();}}catch(e){jobs=[];storageError="Media history could not be loaded: "+e.message;log(storageError);}
  function persist(){try{const tmp=history+".tmp";fs.writeFileSync(tmp,JSON.stringify(jobs,null,2),{mode:0o600});fs.renameSync(tmp,history);}catch(e){storageError="Media history save failed: "+e.message;log(storageError);}}
  function localPath(value,dir=false){
    if(typeof value!=="string"||!value.trim()||value.length>4096||/[\x00-\x1f]/.test(value)||/^[a-z][a-z0-9+.-]*:\/\//i.test(value))throw Error("Enter a local filesystem path.");
    const p=path.resolve(root,value.trim());
    if(!fs.existsSync(p))throw Error("File or folder does not exist: "+p);
    const real=fs.realpathSync(p);
    if(protectedDirs.some(d=>inside(real,d)))throw Error("YTDForge internal data folders cannot be selected.");
    const st=fs.statSync(real);
    if(dir?!st.isDirectory():!st.isFile()||!allowed.has(path.extname(real).toLowerCase()))throw Error(dir?"Choose a folder.":"Choose a supported media file.");
    return real;
  }
  function remoteSources(){
    const items=[];
    for(const j of getDownloads().filter(x=>x.status==="completed"))for(const f of delivery.files(staging,j.id))if(allowed.has(path.extname(f.name).toLowerCase()))items.push({ref:"d:"+j.id+":"+f.id,name:f.name,size:f.size,group:j.title||"Downloaded media"});
    for(const j of jobs.filter(x=>x.status==="completed"))for(const f of delivery.files(remoteOut,j.id))if(allowed.has(path.extname(f.name).toLowerCase()))items.push({ref:"m:"+j.id+":"+f.id,name:f.name,size:f.size,group:"Media Tools output"});
    return items;
  }
  function input(ref){
    if(!network)return localPath(ref);
    const m=String(ref).match(/^([dm]):([a-f0-9-]+):([A-Za-z0-9_-]+)$/i);if(!m)throw Error("Select a completed server media file.");
    const list=m[1]==="d"?getDownloads():jobs,base=m[1]==="d"?staging:remoteOut;
    if(!list.some(j=>j.id===m[2]&&j.status==="completed"))throw Error("Source job is not completed.");
    const f=delivery.files(base,m[2]).find(x=>x.id===m[3]&&allowed.has(path.extname(x.name).toLowerCase()));if(!f)throw Error("Source file unavailable.");
    return path.join(delivery.jobFolder(base,m[2]),f.name);
  }
  const mime={".mp4":"video/mp4",".m4v":"video/mp4",".mov":"video/quicktime",".webm":"video/webm",".mkv":"video/x-matroska",".mp3":"audio/mpeg",".m4a":"audio/mp4",".wav":"audio/wav",".ogg":"audio/ogg",".opus":"audio/ogg",".flac":"audio/flac",".weba":"audio/webm",".oga":"audio/ogg",".aac":"audio/aac"};
  function preview(ref){
    const file=input(ref),type=mime[path.extname(file).toLowerCase()];if(!type)throw Error("This file container is not supported by the built-in player; convert it first.");
    for(const [k,v] of previews)if(v.expiry<Date.now())previews.delete(k);
    while(previews.size>=32)previews.delete(previews.keys().next().value);
    const id=crypto.randomBytes(24).toString("hex");previews.set(id,{ref,expiry:Date.now()+3600000});return {url:"/api/media/preview/"+id,name:path.basename(file),type};
  }
  function servePreview(req,res,id){
    let fd;
    try{
      const v=previews.get(id);if(!v||v.expiry<Date.now())throw Error("Preview expired.");
      const file=input(v.ref),type=mime[path.extname(file).toLowerCase()];if(!type)throw Error("Unsupported preview.");
      fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
      const stat=fs.fstatSync(fd);if(!stat.isFile()||network&&stat.nlink!==1)throw Error("Invalid media file.");
      let start=0,end=stat.size-1,status=200;
      const headers={"Content-Type":type,"Accept-Ranges":"bytes","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
      if(req.headers.range){
        const m=String(req.headers.range).match(/^bytes=(\d*)-(\d*)$/);
        if(m&&(m[1]||m[2])){if(!m[1])start=Math.max(0,stat.size-Number(m[2]));else{start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]));}}
        if(!m||!m[1]&&!m[2]||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=stat.size){fs.closeSync(fd);fd=undefined;res.writeHead(416,{"Content-Range":"bytes */"+stat.size});return res.end();}
        status=206;headers["Content-Range"]="bytes "+start+"-"+end+"/"+stat.size;
      }
      headers["Content-Length"]=stat.size?end-start+1:0;res.writeHead(status,headers);
      if(req.method==="HEAD"||!stat.size){fs.closeSync(fd);return res.end();}
      const stream=fs.createReadStream(file,{fd,autoClose:true,start,end});fd=undefined;require("node:stream").pipeline(stream,res,()=>{});
    }catch(e){if(fd!==undefined)try{fs.closeSync(fd);}catch{}if(!res.headersSent)res.writeHead(404);res.end();}
  }
  function list(value,recursive=false){
    if(network)return {network:true,entries:remoteSources()};
    let dir;
    try{dir=localPath(value||"downloads",true);}catch(e){if(value)throw e;dir=root;}
    const entries=[],pending=[dir];let seen=0,folders=0,truncated=false;
    // Bounded recursive listing makes per-video subfolders easy to merge.
    // Never follow directory symlinks or descend into application internals.
    while(pending.length){
      if(++folders>500||seen>=10000||entries.length>=2000){truncated=true;break;}
      const current=pending.shift();
      let children;try{children=fs.readdirSync(current,{withFileTypes:true});}catch(e){if(current===dir)throw e;continue;}
      for(const entry of children){
        if(++seen>10000||entries.length>=2000){truncated=true;break;}
        if(entry.name.startsWith(".")||entry.isSymbolicLink())continue;
        const p=path.join(current,entry.name);if(protectedDirs.some(d=>inside(p,d)))continue;
        if(entry.isDirectory()){
          if(current===dir)entries.push({name:entry.name,ref:p,directory:true});
          if(recursive&&pending.length<500)pending.push(p);else if(recursive)truncated=true;
        }else if(entry.isFile()&&allowed.has(path.extname(entry.name).toLowerCase())){
          try{entries.push({name:recursive?path.relative(dir,p):entry.name,ref:p,directory:false,size:fs.statSync(p).size});}catch{}
        }
      }
    }
    entries.sort((a,b)=>Number(b.directory)-Number(a.directory)||a.name.localeCompare(b.name));
    return {network:false,dir,parent:path.dirname(dir)===dir?null:path.dirname(dir),entries,truncated};
  }
  function ensureTools(){const t=getTools();if(!t.ffmpeg?.ok||!t.ffprobe?.ok)throw Error("FFmpeg and FFprobe are both required. Install them and refresh Diagnostics.");if(storageError)throw Error(storageError);return t;}
  function runProbe(file,control){
    const t=ensureTools();
    return new Promise((resolve,reject)=>{
      const p=spawn(t.ffprobe.path,["-v","error","-protocol_whitelist","file","-show_format","-show_streams","-show_data_hash","sha256","-of","json",file],{cwd:root,env:childEnv,windowsHide:true,stdio:["ignore","pipe","pipe"]});if(control)control.proc=p;
      let out="",err="",settled=false;
      const finish=(e,v)=>{if(settled)return;settled=true;clearTimeout(timer);e?reject(e):resolve(v);};
      const timer=setTimeout(()=>{p.kill();finish(Error("FFprobe timed out."));},25000);
      p.stdout.on("data",b=>{out+=b.toString();if(out.length>4*1024*1024){p.kill();finish(Error("Media metadata too large."));}});
      p.stderr.on("data",b=>err=(err+b.toString()).slice(-4000));p.once("error",finish);p.once("close",code=>{
        if(code!==0)return finish(Error("FFprobe could not inspect "+path.basename(file)+": "+err.trim()));
        try{const p=JSON.parse(out);if(!Array.isArray(p.streams))throw Error("No streams.");finish(null,p);}catch(e){finish(e);}
      });
    });
  }
  function concise(file,p){return {name:path.basename(file),duration:Number(p.format?.duration)||0,size:Number(p.format?.size)||0,bitrate:Number(p.format?.bit_rate)||0,container:p.format?.format_name||"",streams:p.streams.map(s=>({type:s.codec_type,codec:s.codec_name,attachedPicture:!!s.disposition?.attached_pic, width:s.width,height:s.height,fps:s.avg_frame_rate,channels:s.channels,sampleRate:s.sample_rate,language:s.tags?.language}))};}
  async function inspect(ref){if(inspections>=1||active)throw Error("Wait for the current media operation to finish.");inspections++;try{const f=input(ref),p=await runProbe(f);return concise(f,p);}finally{inspections--;}}
  function outputFolder(raw,id){
    if(network){const d=delivery.jobFolder(remoteOut,id);fs.mkdirSync(d,{recursive:true});return d;}
    const p=path.resolve(root,String(raw||"media-output").trim());
    if(/[\x00-\x1f]/.test(String(raw||""))||samePath(p,path.dirname(p))||protectedDirs.some(d=>inside(p,d)||inside(d,p)))throw Error("Choose a dedicated output folder outside app internals.");
    fs.mkdirSync(p,{recursive:true});const real=fs.realpathSync(p);
    if(protectedDirs.some(d=>inside(real,d)||inside(d,real)))throw Error("Invalid output folder.");
    return real;
  }
  function outName(raw,ext,operation){let n=String(raw||operation+"-"+new Date().toISOString().replace(/[:.]/g,"-")).trim();if(n.toLowerCase().endsWith("."+ext))n=n.slice(0,-ext.length-1);if(!n||n.length>120||/[\\/<>:"|?*\x00-\x1f]/.test(n)||n==="."||n===".."||/[. ]$/.test(n)||/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(n))throw Error("Choose a valid output filename without a path.");return n+"."+ext;}
  function append(j,line){try{const f=path.join(logs,j.id+".log");if(!fs.existsSync(f)||fs.statSync(f).size<2*1024*1024)fs.appendFileSync(f,line+"\n");}catch{}}
  function logText(id){if(!jobs.some(j=>j.id===id))throw Error("Media job not found.");const f=path.join(logs,id+".log");if(!fs.existsSync(f))return "";let s=fs.readFileSync(f,"utf8");if(network)s=s.split(root).join("[server]");return s.slice(-100000);}
  function capacity(){if(!network)return 0;let size=0;for(const e of fs.readdirSync(remoteOut,{withFileTypes:true}))if(e.isDirectory()&&!e.isSymbolicLink())for(const f of fs.readdirSync(path.join(remoteOut,e.name),{withFileTypes:true}))if(f.isFile())size+=fs.statSync(path.join(remoteOut,e.name,f.name)).size;return size;}
  function options(b){
    const op=operations[b.operation];if(!op)throw Error("Choose a media operation.");
    if(!Array.isArray(b.inputs)||b.inputs.length<op.min||b.inputs.length>op.max)throw Error(op.name+" needs "+(op.min===op.max?op.min:op.min+"–"+op.max)+" input file(s).");
    const format=b.operation==="track"?"mka":String(b.format||formats[op.kind][0]);
    if(b.operation!=="track"&&!formats[op.kind].includes(format))throw Error("Unsupported output format.");
    const quality=["high","balanced","small"].includes(b.quality)?b.quality:"balanced",resolution=[0,480,720,1080].includes(Number(b.resolution))?Number(b.resolution):0;
    const start=["trim","frame"].includes(b.operation)?sec(b.start||0):0,end=b.operation!=="trim"||b.end===""||b.end==null?null:sec(b.end);
    if(b.operation==="trim"&&(end===null||end<=start))throw Error("Trim end must be later than start.");
    const encode=b.encode===true,joinMode=["auto","copy","encode"].includes(b.joinMode)?b.joinMode:encode?"encode":"copy";
    if(b.operation==="merge"&&encode&&!formats.video.includes(format))throw Error("Choose MP4, MKV, WebM, AVI or MOV for re-encoding.");
    if(b.operation==="join"&&joinMode==="encode"&&!["mp4","mkv","mov"].includes(format))throw Error("Normalized joining supports MP4, MKV or MOV.");
    return {operation:b.operation,inputs:b.inputs,format,quality,resolution,start,end,encode,joinMode,shortest:b.shortest===true,outputName:b.outputName,outputDir:b.outputDir};
  }
  function build(j,files,probes,o){
    const a=["-hide_banner","-nostdin","-loglevel","warning","-nostats","-progress","pipe:1","-n","-threads","2","-filter_threads","2","-filter_complex_threads","2"];
    const add=(f)=>a.push("-protocol_whitelist","file","-i",f);
    const p=probes[0],v=videoStream(p),au=audioStream(p);let duration=Number(p.format?.duration)||0;
    const needVideo=()=>{if(!v)throw Error("First input has no video stream.");};
    const needAudio=()=>{if(!au)throw Error("Input has no audio stream.");};
    const mapVideo=()=>a.push("-map","0:V:0","-map","0:a:0?");
    const scale=()=>{if(o.resolution)a.push("-vf","scale=-2:"+o.resolution);};
    if(o.operation==="join"){
      if(probes.some(x=>!videoStream(x)))throw Error("All join inputs must contain video.");
      duration=probes.reduce((n,x)=>n+(Number(x.format?.duration)||0),0);
      const same=probes.every(x=>key(x)===key(p));
      const mp4Compatible=o.format!=="mp4"||["h264","hevc","av1","mpeg4","vp9"].includes(v.codec_name)&&(!au||["aac","mp3","ac3","eac3","alac","opus"].includes(au.codec_name));
      const copyAllowed=same&&mp4Compatible;
      const normalize=o.joinMode==="encode"||o.joinMode==="auto"&&!copyAllowed;
      j.joinMethod=normalize?"Compatibility (re-encoding)":"Fast (lossless stream copy)";
      append(j,j.joinMethod+(o.joinMode==="auto"?(normalize?" — input streams or target container differ.":" — compatible input streams."):""));
      if(!normalize){
        if(!copyAllowed)throw Error("Streams or container differ. Select Automatic or Compatibility merge for mixed video clips.");
        const list=path.join(data,j.id+".concat.txt");j.manifest=list;
        const quote=f=>"'"+(process.platform==="win32"?f.replace(/\\/g,"/"):f).replace(/'/g,"'\\''")+"'";
        fs.writeFileSync(list,files.map(f=>"file "+quote(f)).join("\n")+"\n",{mode:0o600});
        a.push("-protocol_whitelist","file","-f","concat","-safe","0","-i",list,"-map","0:V:0","-map","0:a:0?","-c","copy");
      }else{
        if(files.length>20)throw Error("Compatibility re-encoding supports up to 20 clips at once. Use smaller groups or Fast merge for compatible files.");
        if(!["mp4","mkv","mov"].includes(o.format))throw Error("Compatibility merge requires MP4, MKV or MOV.");
        const withAudio=probes.some(x=>audioStream(x));
        // Use the first clip's orientation and frame size at "Keep
        // original"; scaled output retains its display aspect ratio.
        const rotation=Math.abs(Number(v.side_data_list?.find(x=>x.rotation!==undefined)?.rotation||v.tags?.rotate||0))%180;
        const sar=String(v.sample_aspect_ratio||"1:1").split(":").map(Number),pixelRatio=sar[0]>0&&sar[1]>0?sar[0]/sar[1]:1;
        const firstW=rotation===90?v.height:v.width*pixelRatio,firstH=rotation===90?v.width*pixelRatio:v.height;
        const even=x=>Math.max(2,Math.round(x/2)*2),h=even(o.resolution||firstH||720),w=even(h*(firstW/firstH||16/9)),filters=[],parts=[];
        files.forEach(add);
        files.forEach((f,i)=>{
          filters.push("["+i+":V:0]scale="+w+":"+h+":force_original_aspect_ratio=decrease:force_divisible_by=2,pad="+w+":"+h+":(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p,setpts=PTS-STARTPTS[v"+i+"]");
          parts.push("[v"+i+"]");
          if(withAudio){
            const pr=probes[i],vs=videoStream(pr),length=Number(vs.duration)||Number(pr.format?.duration)||0;
            if(audioStream(pr)){
              const cap=length>0&&Number.isFinite(length)?",apad,atrim=duration="+length:"";
              filters.push("["+i+":a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo"+cap+",asetpts=PTS-STARTPTS[a"+i+"]");
            }else{
              if(!(length>0&&Number.isFinite(length)))throw Error("Cannot determine the duration of silent clip "+path.basename(f)+".");
              filters.push("anullsrc=r=48000:cl=stereo,atrim=duration="+length+",aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS[a"+i+"]");
            }
            parts.push("[a"+i+"]");
          }
        });
        filters.push(parts.join("")+"concat=n="+files.length+":v=1:a="+(withAudio?1:0)+"[v]"+(withAudio?"[a]":""));
        a.push("-filter_complex",filters.join(";"),"-map","[v]");if(withAudio)a.push("-map","[a]");a.push(...videoCodec(o.format,o.quality));
      }
    }else if(o.operation==="merge"){
      needVideo();if(!audioStream(probes[1]))throw Error("Second input has no audio stream.");files.forEach(add);
      a.push("-map","0:V:0","-map","1:a:0");if(o.encode)a.push(...videoCodec(o.format,o.quality));else a.push("-c","copy");
      const d2=Number(probes[1].format?.duration)||0;
      if(o.shortest){a.push("-shortest");duration=Math.min(duration,d2);}else duration=Math.max(duration,d2);
    }else{
      add(files[0]);
      if(o.operation==="video"){needVideo();mapVideo();scale();a.push(...videoCodec(o.format,o.quality));}
      if(o.operation==="audio"||o.operation==="normalize"){needAudio();a.push("-map","0:a:0","-vn");if(o.operation==="normalize")a.push("-af","loudnorm=I=-16:TP=-1.5:LRA=11");a.push(...audioCodec(o.format,o.quality));}
      if(o.operation==="track"){needAudio();a.push("-map","0:a:0","-vn","-c:a","copy");}
      if(o.operation==="remux"){a.push("-map","0:v?","-map","0:a?","-c","copy");}
      if(o.operation==="mute"){needVideo();a.push("-map","0:V:0","-an","-c:v","copy");}
      if(o.operation==="trim"){needVideo();if(duration&&o.end>duration+0.1)throw Error("Trim end is beyond media duration.");a.push("-ss",String(o.start),"-t",String(o.end-o.start));mapVideo();if(o.encode){scale();a.push(...videoCodec(o.format,o.quality));}else a.push("-c","copy");duration=o.end-o.start;}
      if(o.operation==="frame"){needVideo();if(duration&&o.start>=duration)throw Error("Frame time is beyond media duration.");a.push("-ss",String(o.start),"-map","0:V:0","-frames:v","1");duration=0;}
    }
    if(["mp4","mov"].includes(o.format))a.push("-movflags","+faststart");
    a.push("-threads","2",j.temp);return {args:a,duration};
  }
  function stop(control){
    if(!control?.proc?.pid)return;
    const proc=control.proc;
    if(process.platform==="win32"){const k=spawn("taskkill",["/PID",String(proc.pid),"/T","/F"],{windowsHide:true,stdio:"ignore"});k.on("error",()=>{try{proc.kill()}catch{}});}
    else{try{process.kill(-proc.pid,"SIGTERM");}catch{try{proc.kill("SIGTERM");}catch{}}const timer=setTimeout(()=>{if(proc.exitCode===null&&proc.signalCode===null)try{process.kill(-proc.pid,"SIGKILL");}catch{try{proc.kill("SIGKILL");}catch{}}},1500);timer.unref();}
  }
  function state(){return {ready:!!getTools().ffmpeg?.ok&&!!getTools().ffprobe?.ok,busy:!!active||!!inspections||!!batchQueue.length,batch:batchId?{id:batchId,waiting:batchQueue.length}:null,storageError,network,jobs:jobs.map(({temp,manifest,...j})=>({...j,output:network?path.basename(j.output):j.output,outputDir:network?null:path.dirname(j.output),error:network?String(j.error||"").split(root).join("[server]"):j.error}))};}
  async function execute(j,o,control,files){
    try{
      const probes=[];for(const f of files){if(control.cancelled)throw Error("Cancelled.");probes.push(await runProbe(f,control));}
      if(control.cancelled)throw Error("Cancelled.");
      const {args,duration}=build(j,files,probes,o);j.duration=duration;j.status="running";persist();append(j,"Started "+operations[o.operation].name+"; originals remain untouched.");
      const result=await new Promise((resolve,reject)=>{
        const p=spawn(getTools().ffmpeg.path,args,{cwd:root,env:childEnv,windowsHide:true,detached:process.platform!=="win32",stdio:["ignore","pipe","pipe"]});control.proc=p;
        let buf="",err="",settled=false,limitError="";
        const finish=(e,v)=>{if(settled)return;settled=true;clearInterval(timer);e?reject(e):resolve(v);};
        const began=Date.now();const timer=setInterval(()=>{if(!network)return;try{if((fs.existsSync(j.temp)&&fs.statSync(j.temp).size>2*1024**3)||capacity()>4*1024**3||Date.now()-began>60*60*1000){limitError="Network media processing limit exceeded.";stop(control);}}catch(e){limitError=e.message;stop(control);}},3000);timer.unref();
        p.stdout.on("data",chunk=>{buf+=chunk.toString();const lines=buf.split(/\r?\n/);buf=lines.pop();for(const line of lines){const [k,v]=line.split("=",2);if(k==="out_time_us"&&duration>0){j.progress=Math.max(j.progress,Math.min(99,Number(v)/1000000/duration*100||0));j.time=Number(v)/1000000;}else if(k==="speed")j.speed=v;}});
        p.stderr.on("data",chunk=>{const s=chunk.toString();err=(err+s).slice(-6000);append(j,s.trimEnd());});
        p.once("error",finish);p.once("close",code=>{if(limitError)return finish(Error(limitError));if(code!==0)return finish(Error(err.trim()||"FFmpeg exited with code "+code));finish(null,true);});
      });
      if(control.cancelled)throw Error("Cancelled.");if(!result||!fs.existsSync(j.temp)||fs.statSync(j.temp).size===0)throw Error("FFmpeg did not produce an output file.");
      if(network&&(fs.statSync(j.temp).size>2*1024**3||capacity()>4*1024**3))throw Error("Network media storage limit exceeded.");
      // Publish without ever overwriting an existing file.
      try{fs.linkSync(j.temp,j.output);}catch(e){if(e.code==="EEXIST")throw Error("Output already exists; choose a different name.");fs.copyFileSync(j.temp,j.output,fs.constants.COPYFILE_EXCL);}
      j.status="completed";j.progress=100;append(j,"Completed: "+path.basename(j.output));
    }catch(e){j.status=control.cancelled?"cancelled":"failed";j.error=String(e.message||e).slice(0,4000);append(j,j.error);}
    finally{for(const f of [j.temp,j.manifest])if(f)try{fs.unlinkSync(f);}catch{}delete j.temp;delete j.manifest;j.ended=new Date().toISOString();j.speed="";active=null;persist();nextBatch();}
  }
  function prepare(body){
    ensureTools();
    const o=options(body),files=o.inputs.map(input);if(new Set(files).size!==files.length&&o.operation!=="join")throw Error("Choose distinct input files.");
    if(network&&capacity()>=4*1024**3)throw Error("Network Media Tools storage is full; ask the server operator to clean up.");
    const id=crypto.randomUUID(),folder=outputFolder(o.outputDir,id),name=outName(o.outputName,o.format,o.operation==="join"?"Merged":o.operation),output=path.join(folder,name);
    if(files.some(f=>samePath(f,output))||fs.existsSync(output))throw Error("Output already exists; choose a new filename.");
    const temp=path.join(folder,".ytdforge-"+id+"-partial."+o.format),j={id,operation:o.operation,label:operations[o.operation].name,inputs:files.map(f=>path.basename(f)),output,status:"preparing",progress:0,time:0,speed:"",error:"",created:new Date().toISOString(),ended:null,temp};
    return {j,o,files};
  }
  function launch(entry){
    const {j,o,files}=entry;j.status="preparing";
    const control={job:j,cancelled:false,proc:null};active=control;persist();
    if(storageError){active=null;j.status="failed";j.error=storageError;throw Error(storageError);}
    append(j,"Preparing inputs: "+j.inputs.join(", "));execute(j,o,control,files);
  }
  function start(body){
    if(active||inspections||batchQueue.length)throw Error("Wait or stop the active Media Tools operation.");
    const entry=prepare(body);jobs.push(entry.j);launch(entry);return {id:entry.j.id};
  }
  function cancelPending(){
    for(const {j} of batchQueue){j.status="cancelled";j.ended=new Date().toISOString();append(j,"Batch cancelled before processing.");}
    batchQueue=[];batchId=null;persist();
  }
  function nextBatch(){
    if(!batchQueue.length){batchId=null;return;}
    if(storageError){cancelPending();return;}
    const entry=batchQueue.shift();try{launch(entry);}catch(e){entry.j.status="failed";entry.j.error=e.message;cancelPending();}
  }
  function batch(body){
    if(active||inspections||batchQueue.length)throw Error("Wait or stop the active Media Tools operation.");
    const op=operations[body.operation];
    if(!op||op.min!==1||op.max!==1||!Array.isArray(body.inputs)||body.inputs.length<2||body.inputs.length>100)throw Error("Batch processing requires 2–100 files and a single-file operation.");
    if(new Set(body.inputs.map(input)).size!==body.inputs.length)throw Error("Choose distinct batch inputs.");
    const prefix=String(body.outputName||body.operation).trim().slice(0,75),id=crypto.randomUUID();
    const entries=body.inputs.map((ref,i)=>prepare({...body,inputs:[ref],outputName:prefix+"-"+String(i+1).padStart(3,"0")+"-"+id.slice(0,8)}));
    for(const entry of entries){entry.j.status="waiting";entry.j.batchId=id;jobs.push(entry.j);}
    batchId=id;batchQueue=entries.slice();persist();if(storageError){cancelPending();throw Error(storageError);}nextBatch();return {id:entries[0].j.id,batchId:id,total:entries.length};
  }
  function cancel(id){if(!active||active.job.id!==id)throw Error("Media job is not running.");if(batchId)cancelPending();active.cancelled=true;active.job.status="stopping";stop(active);return {};}
  async function open(id){if(network)throw Error("Server folders cannot be opened remotely.");const j=jobs.find(x=>x.id===id&&x.status==="completed");if(!j)throw Error("Completed media job not found.");const dest=path.dirname(j.output);if(desktop)return {nativePath:dest};await openFolder(dest);return {};}
  function transfer(req,res,id,fid){if(!network||!jobs.some(j=>j.id===id&&j.status==="completed"))return false;delivery.transfer(req,res,remoteOut,id,fid);return true;}
  function outputs(id){if(!network||!jobs.some(j=>j.id===id&&j.status==="completed"))throw Error("Completed media job not found.");return delivery.files(remoteOut,id);}
  return {list,input,inspect,start,batch,preview,servePreview,state,cancel,open,outputs,transfer,logText,busy:()=>!!active||!!inspections||!!batchQueue.length,stop:()=>{if(batchId)cancelPending();if(active){active.cancelled=true;stop(active);}}};
}
module.exports={makeMediaTools,operations,formats};
