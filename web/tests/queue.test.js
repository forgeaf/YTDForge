"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),net=require("node:net");
const {spawn}=require("node:child_process");
const wait=ms=>new Promise(r=>setTimeout(r,ms));
test("offline queue lifecycle, safe requests, metadata, fallback, cancellation, recovery",{skip:process.platform==="win32",timeout:35000},async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ytdforge-test-"));
  for(const name of ["server.js","runtime-tools.js","package.json","public","network.js","folder-open.js","delivery.js","media-tools.js","download-order.js"])fs.cpSync(path.join(__dirname,"..",name),path.join(dir,name),{recursive:true});
  const mock=path.join(__dirname,"mock-tool.js");
  const port=await new Promise(r=>{const s=net.createServer();s.listen(0,"127.0.0.1",()=>{const p=s.address().port;s.close(()=>r(p));});});
  const origin="http://127.0.0.1:"+port;let proc,token;
  async function get(r){return (await fetch(origin+r)).json();}
  async function post(r,b,custom={}){return (await fetch(origin+r,{method:"POST",headers:{"Content-Type":"application/json","X-YTDForge-Token":token,...custom},body:JSON.stringify(b)})).json();}
  async function until(fn){for(let i=0;i<100;i++){const s=await get("/api/state");if(fn(s))return s;await wait(80);}throw Error("Timed out");}
  async function start(){proc=spawn(process.execPath,[path.join(dir,"server.js")],{env:{...process.env,PORT:String(port),YTDLP_PATH:mock,YTDLP_DENO_PATH:mock,FFMPEG_PATH:mock},stdio:"ignore"});for(let i=0;i<100;i++){try{token=(await get("/api/state")).token;return;}catch{}await wait(80);}throw Error("Server failed to start");}
  async function close(){if(proc&&proc.exitCode===null){proc.kill();await new Promise(r=>proc.once("exit",r));}}
  t.after(async()=>{await close();fs.rmSync(dir,{recursive:true,force:true});});
  await start();
  assert.equal((await get("/api/state")).version,"1.0.14");
  assert.equal((await post("/api/control",{action:"resume"},{"X-YTDForge-Token":"wrong"})).ok,false);
  assert.equal((await post("/api/control",{action:"resume"},{Origin:"https://foreign.test"})).ok,false);
  const info=await post("/api/info",{url:"https://example.test/video"});assert.equal(info.title,"Sample video");
  assert.equal(info.formats[0].id,"18");assert.equal(info.formats[0].size,2048);assert.equal(info.formats[0].url,undefined);assert.equal(info.formats[0].http_headers,undefined);
  const sites=await get("/api/sites");assert.equal(sites.count,3);assert.ok(sites.sites.some(x=>x.name==="Vimeo"));
  const expand=await post("/api/expand",{url:"https://example.test/list"});assert.equal(expand.items.length,2);
  assert.equal((await post("/api/submit",{items:[{url:"file:///etc/passwd"}],settings:{}})).ok,false);
  assert.equal((await post("/api/submit",{items:[{url:"https://example.test/video"}],settings:{extra:"--exec command"}})).ok,false);
  assert.equal((await post("/api/submit",{items:[{url:"https://example.test/video"}],settings:{outDir:"../escape"}})).ok,false);
  const a=await post("/api/submit",{items:["fast","fallback","drm"].map(x=>({url:"https://example.test/"+x})),settings:{mergeStreams:true},concurrency:3});
  assert.equal(a.ok,true);
  let s=await until(x=>x.jobs.every(j=>["completed","failed"].includes(j.status)));
  assert.equal(s.jobs[0].status,"completed");assert.equal(s.jobs[1].status,"completed");assert.equal(s.jobs[2].status,"failed");
  assert.match((await get("/api/job/"+a.ids[1]+"/log")).log,/Retrying using H.264/);
  assert.match((await get("/api/job/"+a.ids[2]+"/log")).log,/DRM/);
  const b=await post("/api/submit",{items:["slow-one","slow-two","fast-waiting"].map(x=>({url:"https://example.test/"+x})),settings:{},concurrency:2});
  s=await until(x=>x.jobs.filter(j=>j.status==="running").length===2);
  assert.equal(s.jobs.filter(j=>j.status==="queued").length,1);
  // Clear only terminal activity, retain all queue records, logs and active jobs.
  assert.equal((await post("/api/control",{action:"clear-finished"})).ok,true);
  s=await get("/api/state");
  assert.equal(s.jobs.length,6);
  assert.equal(s.jobs.filter(j=>j.archived===true).length,3);
  assert.ok(s.jobs.filter(j=>["queued","running","stopping"].includes(j.status)).every(j=>!j.archived));
  assert.match((await get("/api/job/"+a.ids[1]+"/log")).log,/Retrying using H.264/);

  assert.equal((await post("/api/control",{action:"pause"})).ok,true);
  assert.equal((await post("/api/control",{action:"stop"})).ok,true);
  s=await until(x=>x.jobs.filter(j=>j.status==="cancelled").length===2);
  assert.equal(s.paused,true);assert.equal(s.jobs.at(-1).status,"queued");
  assert.doesNotMatch((await get("/api/job/"+b.ids[0]+"/log")).log,/Retrying/);
  await close();await start();s=await get("/api/state");assert.equal(s.paused,true);assert.equal(s.jobs.at(-1).status,"queued");assert.equal(s.jobs.length,6);
  assert.equal(s.jobs.filter(j=>j.archived===true).length,3);
  assert.equal((await post("/api/control",{action:"restore-finished"})).ok,true);
  s=await get("/api/state");assert.equal(s.jobs.filter(j=>j.archived===true).length,0);
  await post("/api/control",{action:"resume"});s=await until(x=>x.jobs.at(-1).status==="completed");
  assert.equal(s.jobs.at(-1).progress,100);
  await post("/api/control",{action:"pause"});await post("/api/retry",{id:b.ids[0]});s=await get("/api/state");assert.equal(s.jobs.find(j=>j.id===b.ids[0]).status,"queued");
  await post("/api/control",{action:"cancel-queued"});s=await get("/api/state");assert.equal(s.jobs.find(j=>j.id===b.ids[0]).status,"cancelled");
  const dup=await post("/api/submit",{items:[{url:"https://youtu.be/abcdefghijk"},{url:"https://www.youtube.com/shorts/abcdefghijk?si=foo"}],settings:{},start:false,skipDuplicates:true});
  assert.equal(dup.ids.length,1);assert.equal(dup.skipped,1);
  const repeat=await post("/api/submit",{items:[{url:"https://www.youtube.com/watch?v=abcdefghijk"}],settings:{},start:false,skipDuplicates:true});assert.equal(repeat.ids.length,0);assert.equal(repeat.skipped,1);
  const force=await post("/api/submit",{items:[{url:"https://www.youtube.com/watch?v=abcdefghijk"}],settings:{},start:false,skipDuplicates:false});assert.equal(force.ids.length,1);
  const otherFormat=await post("/api/submit",{items:[{url:"https://www.youtube.com/watch?v=abcdefghijk"}],settings:{mode:"audio-best"},start:false,skipDuplicates:true});assert.equal(otherFormat.ids.length,1);
});
