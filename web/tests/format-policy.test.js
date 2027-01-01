"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),net=require("node:net");
const {spawn}=require("node:child_process");
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function host(t,hasFFmpeg){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ytdforge-format-policy-"));
  const mock=path.join(__dirname,"mock-tool.js"),ffmpeg=hasFFmpeg?mock:path.join(dir,"missing-ffmpeg");
  const port=await new Promise(r=>{const s=net.createServer();s.listen(0,"127.0.0.1",()=>{const p=s.address().port;s.close(()=>r(p));});});
  const origin="http://127.0.0.1:"+port;
  const child=spawn(process.execPath,[path.join(__dirname,"../server.js")],{env:{...process.env,PORT:String(port),YTDFORGE_DATA_ROOT:dir,YTDFORGE_DESKTOP:"0",YTDFORGE_NETWORK:"0",YTDLP_PATH:mock,YTDLP_DENO_PATH:mock,FFMPEG_PATH:ffmpeg,FFPROBE_PATH:ffmpeg},stdio:"ignore"});
  t.after(async()=>{if(child.exitCode===null){child.kill();await new Promise(r=>child.once("exit",r));}fs.rmSync(dir,{recursive:true,force:true});});
  const get=async route=>(await fetch(origin+route)).json();let state;
  for(let i=0;i<100;i++){try{state=await get("/api/state");if(state.ok)break;}catch{}await wait(50);}
  assert.ok(state?.ok);assert.equal(state.tools.ffmpeg.ok,hasFFmpeg);
  const post=async(route,body)=>(await fetch(origin+route,{method:"POST",headers:{"Content-Type":"application/json","X-YTDForge-Token":state.token},body:JSON.stringify(body)})).json();
  async function submit(settings){
    const res=await post("/api/submit",{items:[{url:"https://example.test/fixture"}],settings});if(!res.ok)return res;
    const id=res.ids[0];let job;
    for(let i=0;i<100;i++){const q=await get("/api/state");job=q.jobs.find(j=>j.id===id);if(["completed","failed"].includes(job?.status))break;await wait(40);}
    assert.equal(job.status,"completed",job.error);
    return {...res,log:(await get("/api/job/"+id+"/log")).log};
  }
  return {get,submit};
}
test("all format choices determine track handling with FFmpeg, including stale checkbox settings",{skip:process.platform==="win32",timeout:30000},async t=>{
  const h=await host(t,true);
  const cases=[
    ["video","bv*+ba/b","explicit-merge"],
    ["video-compatible","bv*[vcodec^=avc1]+ba[acodec^=mp4a]/b[vcodec^=avc1][acodec^=mp4a]","explicit-merge"],
    ["video-1080","bv*[height<=1080]+ba/b[height<=1080]","explicit-merge"],
    ["video-720","bv*[height<=720]+ba/b[height<=720]","explicit-merge"],
    ["video-separate","bv,ba","no-merge"],
    ["video-only","bv","no-merge"],
    ["audio-best","bestaudio/best","no-merge"]
  ];
  for(const [mode,fmt,flag] of cases){
    const j=await h.submit({mode,mergeStreams:false});
    assert.ok(j.ok,j.error);assert.ok(j.log.includes("[mock format] "+fmt+" "+flag),j.log);
  }
  assert.equal((await h.submit({mode:"audio-mp3"})).ok,true);
  assert.deepEqual((await h.get("/api/media/state")).jobs,[],"downloads must never create a folder merge job");
});
test("missing FFmpeg falls back to a matching combined format, reports skipped embeds and rejects MP3 conversion",{skip:process.platform==="win32",timeout:30000},async t=>{
  const h=await host(t,false);
  const cases=[["video","b"],["video-compatible","b[vcodec^=avc1][acodec^=mp4a]"],["video-1080","b[height<=1080]"],["video-720","b[height<=720]"]];
  for(const [mode,fmt] of cases){
    const j=await h.submit({mode,mergeStreams:true,metadata:true,thumbnail:true});
    assert.ok(j.ok,j.error);assert.ok(j.log.includes("[mock format] "+fmt+" no-merge"),j.log);
    assert.match(j.log,/FFmpeg unavailable: requesting a pre-combined/);
    assert.match(j.log,/embedding skipped/);
  }
  const separate=await h.submit({mode:"video-separate"});assert.match(separate.log,/\[mock format\] bv,ba no-merge/);
  const audio=await h.submit({mode:"audio-best"});assert.match(audio.log,/\[mock format\] bestaudio no-merge/);
  const mp3=await h.submit({mode:"audio-mp3"});assert.equal(mp3.ok,false);assert.match(mp3.error,/MP3 conversion requires FFmpeg/);
  assert.deepEqual((await h.get("/api/media/state")).jobs,[]);
});
