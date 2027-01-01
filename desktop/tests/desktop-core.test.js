"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),net=require("node:net");
const {spawn}=require("node:child_process");
const wait=ms=>new Promise(r=>setTimeout(r,ms));
test("desktop backend uses dedicated writable root and validates native path",{skip:process.platform==="win32",timeout:35000},async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ytdforge-desktop-")),data=path.join(dir,"data-root"),external=path.join(dir,"chosen-downloads");
  const port=await new Promise(r=>{const s=net.createServer();s.listen(0,"127.0.0.1",()=>{const p=s.address().port;s.close(()=>r(p));});});
  const mock=path.join(__dirname,"mock-tool.js"),root=path.join(__dirname,".."),origin="http://127.0.0.1:"+port;
  const child=spawn(process.execPath,[path.join(root,"server.js")],{env:{...process.env,PORT:String(port),YTDFORGE_DATA_ROOT:data,YTDFORGE_DESKTOP:"1",YTDFORGE_NETWORK:"0",YTDFORGE_INSTANCE:"test-instance",YTDLP_PATH:mock,YTDLP_DENO_PATH:mock,FFMPEG_PATH:mock},stdio:"ignore"});
  t.after(async()=>{if(child.exitCode===null){child.kill();await new Promise(r=>child.once("exit",r));}fs.rmSync(dir,{recursive:true,force:true});});
  let state;
  for(let i=0;i<100;i++){try{state=await(await fetch(origin+"/api/state")).json();if(state.ok)break;}catch{}await wait(80);}
  assert.equal(state.desktop,true);assert.equal(state.network,false);assert.equal(state.instance,"test-instance");
  async function post(route,b){return (await fetch(origin+route,{method:"POST",headers:{"Content-Type":"application/json","X-YTDForge-Token":state.token},body:JSON.stringify(b)})).json();}
  const diag=await (await fetch(origin+"/api/diagnostics")).json();assert.equal(diag.root,data);
  const defaultOpened=await post("/api/open",{outDir:"downloads"});assert.equal(defaultOpened.nativePath,path.join(data,"downloads"));
  assert.equal((await post("/api/open",{outDir:"electron-profile"})).ok,false);
  assert.equal((await post("/api/open",{outDir:"cache"})).ok,false);
  const defaultJob=await post("/api/submit",{items:[{url:"https://example.test/fast-default"}],settings:{mergeStreams:true}});assert.equal(defaultJob.ok,true);
  for(let i=0;i<100;i++){state=await(await fetch(origin+"/api/state")).json();if(state.jobs.find(x=>x.id===defaultJob.ids[0])?.status==="completed")break;await wait(80);}
  assert.equal(state.jobs.find(x=>x.id===defaultJob.ids[0]).status,"completed");
  assert.equal(fs.readFileSync(path.join(data,"downloads","Mock file.mp4"),"utf8"),"mock-original-video-bytes");
  assert.ok(fs.existsSync(path.join(data,"jobs",defaultJob.ids[0],"job.log")));
  const opened=await post("/api/open",{outDir:external});assert.equal(opened.nativePath,external);
  assert.equal((await post("/api/open",{outDir:path.join(data,"data")})).ok,false);
  const j=await post("/api/submit",{items:[{url:"https://example.test/fast-one"}],settings:{outDir:external}});assert.equal(j.ok,true);
  for(let i=0;i<100;i++){state=await(await fetch(origin+"/api/state")).json();if(state.jobs.find(x=>x.id===j.ids[0])?.status==="completed")break;await wait(80);}
  assert.equal(state.jobs.find(x=>x.id===j.ids[0]).status,"completed");assert.equal(fs.readFileSync(path.join(external,"Mock file.mp4"),"utf8"),"mock-original-video-bytes");assert.ok(fs.existsSync(path.join(data,"data","queue.json")));
});
