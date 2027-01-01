"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),net=require("node:net");
const {spawn}=require("node:child_process");
const wait=ms=>new Promise(r=>setTimeout(r,ms));
test("authenticated network mode, delivery, ranges, job isolation, URL restrictions",{skip:process.platform==="win32",timeout:35000},async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ytdforge-network-"));
  const mock=path.join(__dirname,"mock-tool.js"),root=path.join(__dirname,"..");
  const port=await new Promise(r=>{const s=net.createServer();s.listen(0,"127.0.0.1",()=>{const p=s.address().port;s.close(()=>r(p));});});
  const origin="http://127.0.0.1:"+port,password="network-test-password-with-length";
  const auth="Basic "+Buffer.from("ytdforge:"+password).toString("base64");
  let child;
  t.after(async()=>{if(child?.exitCode===null){child.kill();await new Promise(r=>child.once("exit",r));}fs.rmSync(dir,{recursive:true,force:true});});
  child=spawn(process.execPath,[path.join(root,"server.js")],{env:{...process.env,PORT:String(port),YTDFORGE_DATA_ROOT:dir,YTDFORGE_NETWORK:"1",YTDFORGE_NET_ORIGIN:origin,YTDFORGE_NET_PASSWORD:password,YTDFORGE_TRUSTED_NETWORK_HTTP:"1",YTDLP_PATH:mock,YTDLP_DENO_PATH:mock,FFMPEG_PATH:mock},stdio:"ignore"});
  let state;
  async function get(route,headers={}){return fetch(origin+route,{headers:{Authorization:auth,...headers}});}
  for(let i=0;i<100;i++){try{state=await(await get("/api/state")).json();if(state.ok)break;}catch{}await wait(80);}
  assert.equal(state.network,true);
  assert.equal((await fetch(origin+"/")).status,401);assert.equal((await fetch(origin+"/api/state")).status,401);
  assert.equal((await get("/api/diagnostics")).status,403);
  const post=async(route,body)=>{const r=await fetch(origin+route,{method:"POST",headers:{Authorization:auth,"Content-Type":"application/json","X-YTDForge-Token":state.token},body:JSON.stringify(body)});return r.json();};
  const items=[{url:"https://youtu.be/abcdefghijk",title:"Authorized media sample"}];
  assert.equal((await post("/api/submit",{items:[{url:"https://example.test/private"}],settings:{}})).ok,false);
  assert.equal((await post("/api/info",{url:"https://www.youtube.com/redirect?q=http://127.0.0.1"})).ok,false);
  assert.equal((await post("/api/submit",{items,settings:{cookieMode:"browser"}})).ok,false);
  assert.equal((await post("/api/submit",{items,settings:{extra:"--write-info-json"}})).ok,false);
  assert.equal((await post("/api/open",{outDir:"downloads"})).ok,false);
  assert.equal((await post("/api/shutdown",{})).ok,false);
  const expanded=await post("/api/expand",{url:"https://www.youtube.com/playlist?list=PLabcde"});assert.equal(expanded.items.length,2);
  const j=await post("/api/submit",{items,settings:{target:"client",outDir:"../../account"},concurrency:8});assert.equal(j.ok,true);
  for(let i=0;i<100;i++){state=await(await get("/api/state")).json();if(state.jobs[0]?.status==="completed")break;await wait(80);}
  assert.equal(state.concurrency,3);assert.equal(state.jobs[0].status,"completed");assert.equal(state.jobs[0].target,"client");
  assert.equal(state.tools.path,undefined);assert.equal(state.jobs[0].outDir,"Server delivery storage");
  const base="/api/job/"+j.ids[0]+"/files",listing=await(await get(base)).json();
  assert.equal(listing.files.length,1);const f=listing.files[0];assert.equal(f.name,"Mock file.mp4");
  const route=base+"/"+f.id;assert.equal((await fetch(origin+route)).status,401);
  const response=await get(route);assert.equal(response.status,200);assert.match(response.headers.get("content-disposition"),/attachment/);assert.equal(await response.text(),"mock-original-video-bytes");
  const partial=await get(route,{Range:"bytes=5-12"});assert.equal(partial.status,206);assert.equal(await partial.text(),"original");
  assert.equal((await get(route,{Range:"bytes=10000-"})).status,416);
  assert.equal((await get(base+"/Li4vYXBwLmpz")).status,404);
  assert.equal((await get("/api/job/00000000-0000-0000-0000-000000000000/files")).status,404);
  assert.equal(fs.existsSync(path.join(dir,"data","queue.json")),false);
  assert.equal(fs.existsSync(path.join(dir,"network-downloads",j.ids[0],"Mock file.mp4")),true);
  assert.equal((await get("/api/state",{Origin:"https://external.test"})).status,403);
});
