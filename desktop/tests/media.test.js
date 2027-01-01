"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),net=require("node:net");
const {spawn,spawnSync}=require("node:child_process");
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ff=process.env.FFMPEG_TEST_PATH||"ffmpeg",fp=process.env.FFPROBE_TEST_PATH||"ffprobe";
const available=spawnSync(ff,["-version"],{stdio:"ignore"}).status===0&&spawnSync(fp,["-version"],{stdio:"ignore"}).status===0;
function cli(command,args){const r=spawnSync(command,args,{encoding:"utf8",timeout:30000});if(r.status!==0)throw Error(r.stderr||r.error?.message||"Command failed");return r.stdout;}
function port(){return new Promise(r=>{const s=net.createServer();s.listen(0,"127.0.0.1",()=>{const p=s.address().port;s.close(()=>r(p));});});}
async function host(dir,network,t){
  const n=await port(),origin="http://127.0.0.1:"+n,password="media-test-password-12345",auth=network?{Authorization:"Basic "+Buffer.from("ytdforge:"+password).toString("base64")}:{};
  const mock=path.join(__dirname,"mock-tool.js"),root=path.join(__dirname,"..");
  const child=spawn(process.execPath,[path.join(root,"server.js")],{env:{...process.env,PORT:String(n),YTDFORGE_DATA_ROOT:dir,YTDFORGE_NETWORK:network?"1":"0",YTDFORGE_DESKTOP:network?"0":"1",YTDFORGE_NET_ORIGIN:origin,YTDFORGE_NET_PASSWORD:password,YTDFORGE_TRUSTED_NETWORK_HTTP:"1",YTDLP_PATH:mock,YTDLP_DENO_PATH:mock,FFMPEG_PATH:ff,FFPROBE_PATH:fp},stdio:"ignore"});
  t.after(async()=>{if(child.exitCode===null){child.kill();await new Promise(r=>child.once("exit",r));}fs.rmSync(dir,{recursive:true,force:true});});
  const get=async route=>fetch(origin+route,{headers:auth});
  let state;for(let i=0;i<150;i++){try{state=await(await get("/api/state")).json();if(state.ok)break;}catch{}await wait(80);}
  assert.ok(state?.ok,"server ready");assert.equal(state.tools.ffprobe.ok,true);
  const post=async(route,body)=>(await fetch(origin+route,{method:"POST",headers:{...auth,"Content-Type":"application/json","X-YTDForge-Token":state.token},body:JSON.stringify(body)})).json();
  async function runJob(body){const j=await post("/api/media/start",body);assert.equal(j.ok,true,j.error);for(let i=0;i<250;i++){const m=await(await get("/api/media/state")).json(),r=m.jobs.find(x=>x.id===j.id);if(["completed","failed","cancelled"].includes(r?.status)){assert.equal(r.status,"completed",r.error);return r;}await wait(80);}throw Error("FFmpeg operation timed out");}
  return {get,post,process:runJob,origin};
}
function generate(dest,colour="red",size="160x120"){
  cli(ff,["-hide_banner","-loglevel","error","-y","-f","lavfi","-i","color=c="+colour+":s="+size+":r=25","-f","lavfi","-i","anullsrc=r=48000:cl=stereo","-t","0.8","-c:v","libx264","-threads","1","-pix_fmt","yuv420p","-c:a","aac","-shortest",dest]);
}
function info(file){return JSON.parse(cli(fp,["-v","error","-show_streams","-show_format","-of","json",file]));}
test("real FFmpeg local suite: inspect, join, merge, convert, trim, remux, mute, track, frame, normalize",{skip:!available||process.platform==="win32",timeout:120000},async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ytdforge-real-media-")),src=path.join(dir,"source"),out=path.join(dir,"results");fs.mkdirSync(src);
  const first=path.join(src,"one clip.mp4"),second=path.join(src,"two' clip.mp4"),third=path.join(src,"different.mp4"),audio=path.join(src,"silent.m4a");generate(first);generate(second,"blue");generate(third,"green","192x144");
  cli(ff,["-hide_banner","-loglevel","error","-y","-i",first,"-vn","-c:a","copy",audio]);
  const nested=path.join(src,"subfolder");fs.mkdirSync(nested);
  const silent=path.join(nested,"silent-portrait.mp4");
  cli(ff,["-hide_banner","-loglevel","error","-y","-f","lavfi","-i","color=c=yellow:s=120x160:r=24","-t","0.8","-c:v","libx264","-threads","1","-pix_fmt","yuv420p","-an",silent]);
  const silentOriginal=fs.readFileSync(silent),original=fs.readFileSync(first);
  // Simulate parallel downloads with intentionally reversed lexical and finish order.
  const ja="11111111-2222-4333-8444-555555555555",jb="11111111-2222-4333-8444-555555555556";
  fs.mkdirSync(path.join(dir,"data"));fs.mkdirSync(path.join(dir,"jobs",jb),{recursive:true});
  fs.writeFileSync(path.join(dir,"jobs",jb,"job.log"),"[download] Destination: "+first+"\n");
  fs.writeFileSync(path.join(dir,"data","queue.json"),JSON.stringify({jobs:[
    {id:ja,title:"First submitted",url:"https://example.test/one",status:"completed",ended:"2026-12-31T23:22:00Z",settings:{mode:"video",outDir:"source"},outputFiles:[path.basename(second)]},
    {id:jb,title:"Second submitted",url:"https://example.test/two",status:"completed",ended:"2026-12-31T23:20:00Z",settings:{mode:"video",outDir:"source"}}
  ],concurrency:3}));
  const h=await host(dir,false,t);
  const ordered=await h.post("/api/media/download-order",{dir:"source"});assert.equal(ordered.ok,true);assert.equal(ordered.missing.length,0);assert.deepEqual(ordered.entries.map(x=>x.ref),[second,first]);
  const listing=await h.post("/api/media/list",{dir:src});assert.equal(listing.entries.length,5);assert.equal(listing.entries.some(x=>x.ref===silent),false);
  const deep=await h.post("/api/media/list",{dir:src,recursive:true});assert.equal(deep.entries.some(x=>x.ref===silent&&x.name.includes("subfolder")),true);
  const inspected=await h.post("/api/media/inspect",{ref:first});assert.equal(inspected.info.streams[0].codec,"h264");
  const run=(operation,inputs,format,outputName,rest={})=>h.process({operation,inputs,format,outputName,outputDir:out,...rest});
  const joined=await run("join",ordered.entries.map(x=>x.ref),"mp4","joined",{joinMode:"auto"});assert.ok(Number(info(joined.output).format.duration)>1.3);assert.match(joined.joinMethod,/Fast/);
  const normalizedJoin=await run("join",[first,third],"mp4","normalized-join",{joinMode:"auto",resolution:480});assert.match(normalizedJoin.joinMethod,/Compatibility/);assert.equal(info(normalizedJoin.output).streams[0].height,480);
  const combined=await run("join",[silent,first,second],"mp4","Merged-explicit",{encode:true,resolution:0,outputDir:"downloads"});
  assert.equal(path.dirname(combined.output),path.join(dir,"downloads"));
  assert.equal(path.basename(combined.output),"Merged-explicit.mp4");
  const ci=info(combined.output);assert.ok(Number(ci.format.duration)>2);assert.equal(ci.streams.find(x=>x.codec_type==="video").width,120);assert.equal(ci.streams.find(x=>x.codec_type==="video").height,160);
  assert.ok(ci.streams.some(x=>x.codec_type==="audio"));assert.deepEqual(fs.readFileSync(silent),silentOriginal);
  const combinedOriginal=fs.readFileSync(combined.output);
  const chained=await run("video",[combined.output],"mp4","Processed-Merged-explicit",{quality:"balanced"});
  assert.ok(Number(info(chained.output).format.duration)>2);
  assert.deepEqual(fs.readFileSync(combined.output),combinedOriginal);
  const merged=await run("merge",[first,audio],"mkv","merged",{outputDir:undefined});assert.equal(path.dirname(merged.output),path.join(dir,"media-output"));const opened=await h.post("/api/media/open",{id:merged.id});assert.equal(opened.nativePath,path.join(dir,"media-output"));assert.equal(info(merged.output).streams.filter(s=>["video","audio"].includes(s.codec_type)).length,2);
  const converted=await run("video",[first],"mp4","converted",{resolution:480,quality:"small"});assert.equal(info(converted.output).streams[0].height,480);
  const extracted=await run("audio",[first],"mp3","audio");assert.equal(info(extracted.output).streams[0].codec_name,"mp3");
  const trimmed=await run("trim",[first],"mp4","trimmed",{start:"0.1",end:"0.5",encode:true});assert.ok(Number(info(trimmed.output).format.duration)<0.6);
  const remux=await run("remux",[first],"mkv","remuxed");assert.equal(info(remux.output).streams[0].codec_name,"h264");
  const muted=await run("mute",[first],"mp4","muted");assert.equal(info(muted.output).streams.some(s=>s.codec_type==="audio"),false);
  const track=await run("track",[first],"mka","track");assert.equal(info(track.output).streams[0].codec_name,"aac");
  const frame=await run("frame",[first],"png","frame",{start:0.2});assert.ok(fs.statSync(frame.output).size>0);
  const norm=await run("normalize",[audio],"wav","normalized");assert.equal(info(norm.output).streams[0].codec_name,"pcm_s16le");
  assert.deepEqual(fs.readFileSync(first),original);
  assert.equal((await h.post("/api/media/start",{operation:"merge",inputs:[first,audio],format:"mkv",outputDir:"electron-profile"})).ok,false);
  const overwrite=await h.post("/api/media/start",{operation:"video",inputs:[first],format:"mp4",outputName:"converted",outputDir:out});assert.equal(overwrite.ok,false);
  const invalid=await h.post("/api/media/start",{operation:"merge",inputs:[first],format:"mp4",outputDir:out});assert.equal(invalid.ok,false);
  const forbidden=await h.post("/api/media/inspect",{ref:"https://example.test/clip.mp4"});assert.equal(forbidden.ok,false);
  const cancel=await h.post("/api/media/start",{operation:"join",inputs:Array(20).fill(first),format:"mp4",outputName:"cancelled-output",outputDir:out,encode:true,resolution:1080});
  assert.equal(cancel.ok,true);assert.equal((await h.post("/api/media/cancel",{id:cancel.id})).ok,true);
  let stopped;for(let i=0;i<100;i++){const m=await(await h.get("/api/media/state")).json();stopped=m.jobs.find(j=>j.id===cancel.id);if(stopped.status==="cancelled")break;await wait(80);}
  assert.equal(stopped.status,"cancelled");assert.equal(fs.existsSync(path.join(out,"cancelled-output.mp4")),false);assert.deepEqual(fs.readFileSync(first),original);
  const logs=await(await h.get("/api/media/job/"+joined.id+"/log")).json();assert.match(logs.log,/Completed/);
  const dl=await h.post("/api/submit",{items:[{url:"https://example.test/default-format"}],settings:{}});
  for(let i=0;i<100;i++){const s=await(await h.get("/api/state")).json();if(s.jobs.find(x=>x.id===dl.ids[0])?.status==="completed")break;await wait(50);}
  const dlLog=await(await h.get("/api/job/"+dl.ids[0]+"/log")).json();assert.match(dlLog.log,/\[mock format\] bv\*\+ba\/b explicit-merge/);
  const explicit=await h.post("/api/submit",{items:[{url:"https://example.test/explicit-format"}],settings:{mergeStreams:false}});
  for(let i=0;i<100;i++){const s=await(await h.get("/api/state")).json();if(s.jobs.find(x=>x.id===explicit.ids[0])?.status==="completed")break;await wait(50);}
  const expLog=await(await h.get("/api/job/"+explicit.ids[0]+"/log")).json();assert.match(expLog.log,/explicit-merge/);
  const separate=await h.post("/api/submit",{items:[{url:"https://example.test/separate-format"}],settings:{mode:"video-separate",mergeStreams:true}});
  for(let i=0;i<100;i++){const s=await(await h.get("/api/state")).json();if(s.jobs.find(x=>x.id===separate.ids[0])?.status==="completed")break;await wait(50);}
  const sepLog=await(await h.get("/api/job/"+separate.ids[0]+"/log")).json();assert.match(sepLog.log,/\[mock format\] bv,ba no-merge/);
});
test("real FFmpeg network suite: restricted completed source and downloadable result",{skip:!available||process.platform==="win32",timeout:60000},async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ytdforge-network-media-")),id="11111111-2222-4333-8444-555555555555",staging=path.join(dir,"network-downloads",id);
  fs.mkdirSync(staging,{recursive:true});fs.mkdirSync(path.join(dir,"network-data"));
  generate(path.join(staging,"remote.mp4"));
  fs.writeFileSync(path.join(dir,"network-data","queue.json"),JSON.stringify({jobs:[{id,url:"https://www.youtube.com/watch?v=abcdefghijk",title:"Test fixture",status:"completed",settings:{mode:"video",target:"client",outDir:"downloads"},progress:100}],concurrency:1}));
  const h=await host(dir,true,t);
  const list=await h.post("/api/media/list",{dir:"/etc"});assert.equal(list.entries.length,1);assert.match(list.entries[0].ref,/^d:/);
  assert.equal((await h.post("/api/media/inspect",{ref:"/etc/passwd"})).ok,false);
  const sites=await(await h.get("/api/sites")).json();assert.equal(sites.count,2);assert.ok(sites.sites.every(x=>/^youtube/.test(x.name)));
  const remotePreview=await h.post("/api/media/preview",{ref:list.entries[0].ref});assert.equal(remotePreview.ok,true);assert.equal((await h.get(remotePreview.url)).status,200);assert.equal((await fetch(h.origin+remotePreview.url)).status,401);
  const j=await h.process({operation:"audio",inputs:[list.entries[0].ref],format:"wav",outputName:"remote-audio",outputDir:"../../escape"});assert.equal(j.output,"remote-audio.wav");
  const f=(await(await h.get("/api/media/job/"+j.id+"/files")).json()).files[0];
  const reusedRef="m:"+j.id+":"+f.id;
  const inspected=await h.post("/api/media/inspect",{ref:reusedRef});assert.equal(inspected.ok,true);
  const chained=await h.process({operation:"audio",inputs:[reusedRef],format:"m4a",outputName:"Processed-remote-audio"});
  assert.equal(chained.output,"Processed-remote-audio.m4a");
  const r=await h.get("/api/media/job/"+j.id+"/files/"+f.id);assert.equal(r.status,200);assert.equal(Buffer.from(await r.arrayBuffer()).subarray(0,4).toString(),"RIFF");
  assert.equal((await fetch(h.origin+"/api/media/job/"+j.id+"/files/"+f.id)).status,401);
  assert.equal((await h.post("/api/media/open",{id:j.id})).ok,false);
});

test("preview ranges and independent batch processing with real FFmpeg",{skip:!available||process.platform==="win32",timeout:60000},async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ytdforge-studio-")),source=path.join(dir,"downloads"),out=path.join(dir,"media-output");fs.mkdirSync(source);
  const a=path.join(source,"one.mp4"),b=path.join(source,"two.mp4");generate(a);generate(b,"blue");const original=fs.readFileSync(a);
  const h=await host(dir,false,t);
  const preview=await h.post("/api/media/preview",{ref:a});assert.equal(preview.ok,true);assert.equal(preview.type,"video/mp4");assert.ok(!preview.url.includes("one.mp4"));
  const res=await fetch(h.origin+preview.url,{headers:{Range:"bytes=0-31"}});assert.equal(res.status,206);assert.equal(res.headers.get("content-range"),"bytes 0-31/"+original.length);assert.deepEqual(Buffer.from(await res.arrayBuffer()),original.subarray(0,32));
  const invalid=await fetch(h.origin+preview.url,{headers:{Range:"bytes=999999999-"}});assert.equal(invalid.status,416);
  assert.equal((await h.post("/api/media/preview",{ref:"https://example.test/video.mp4"})).ok,false);
  const batch=await h.post("/api/media/batch",{operation:"video",inputs:[a,b],format:"mp4",quality:"small",outputName:"batch",outputDir:out});assert.equal(batch.ok,true,batch.error);assert.equal(batch.total,2);
  let jobs;for(let i=0;i<250;i++){const m=await(await h.get("/api/media/state")).json();jobs=m.jobs.filter(j=>j.batchId===batch.batchId);if(jobs.length===2&&!m.busy)break;await wait(80);}
  assert.equal(jobs.length,2);assert.ok(jobs.every(j=>j.status==="completed"),JSON.stringify(jobs));assert.notEqual(jobs[0].output,jobs[1].output);assert.ok(jobs.every(j=>fs.existsSync(j.output)));assert.deepEqual(fs.readFileSync(a),original);
  const bad=await h.post("/api/media/batch",{operation:"join",inputs:[a,b],format:"mp4",outputDir:out});assert.equal(bad.ok,false);
});
