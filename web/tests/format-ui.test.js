"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"), path=require("node:path"), vm=require("node:vm");
const src=fs.readFileSync(path.join(__dirname,"../public/app.js"),"utf8");
function renderer(network=false){
  const nodes=new Map(),checks=new Set(["folderPerVideo","metadata","thumbnail","subtitles"]);
  function node(id){return {type:checks.has(id)?"checkbox":"text",value:"",checked:false,disabled:false,textContent:"",options:[],style:{},classList:{toggle(){},add(){},remove(){}},addEventListener(){},replaceChildren(){},append(){},setAttribute(){}};}
  function getElementById(id){if(!nodes.has(id))nodes.set(id,node(id));return nodes.get(id);}
  const storage=new Map([["ytdforge-settings",JSON.stringify({mergeStreams:false})]]);
  const ctx=vm.createContext({
    document:{getElementById,createElement:node,documentElement:{dataset:{}}},
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
    setTimeout(){},clearTimeout(){},setInterval(){},URL,confirm:()=>true
  });
  const run=s=>vm.runInContext(s,ctx);
  // Run the actual renderer code; start-up polling is driven explicitly below.
  run(src.replace(/updateDraft\(\);poll\(\);setInterval\(poll,1200\);\s*$/,"updateDraft();"));
  run(`state={tools:{ok:true,ffmpeg:{ok:true}},jobs:[],paused:false,network:${network},desktop:! ${network}};
    var submitted=[];
    post=async (route,body)=>{if(route!=="/api/submit")throw Error("Unexpected route");submitted.push(body.settings);return {ids:["fixture"]};};
    get=async route=>{if(route!=="/api/state")throw Error("Unexpected route");return state;};`);
  return {run,storage};
}
test("format selection is authoritative without a merge checkbox or stale setting",async()=>{
  const {run,storage}=renderer();
  assert.equal(run('settings().mode'),"video");
  assert.equal(run('Object.hasOwn(settings(),"mergeStreams")'),false);
  run('savePrefs();');
  assert.equal(JSON.parse(storage.get("ytdforge-settings")).mergeStreams,undefined);
  for(const mode of ["video","video-compatible","video-1080","video-720","video-separate","video-only","audio-mp3","audio-best"]){
    run('$("mode").value='+JSON.stringify(mode)+';controls();');
    await run('submit([{url:"https://example.test/a"}],false)');
    assert.equal(run('submitted.at(-1).mode'),mode);
    assert.equal(run('Object.hasOwn(submitted.at(-1),"mergeStreams")'),false);
  }
  run('state.tools.ffmpeg.ok=false;controls();');
  assert.match(run('$("settingWarning").textContent'),/FFmpeg not detected/);
  run('$("reset").onclick();');assert.equal(run('settings().mode'),"video");
  const html=fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  assert.doesNotMatch(html,/id="mergeStreams"/);
  assert.match(html,/id="mergeFiles"/);
});
test("network mode sends format choice without obsolete merging preference",async()=>{
  const {run}=renderer(true);
  run('$("mode").value="video-separate";controls();');
  await run('submit([{url:"https://example.test/a"}],false)');
  assert.equal(run('submitted.at(-1).mode'),"video-separate");
  assert.equal(run('Object.hasOwn(submitted.at(-1),"mergeStreams")'),false);
});

test("Clear finished keeps active and waiting jobs and restores local history",async()=>{
  const {run}=renderer();
  run(`state.jobs=[{id:"completed",url:"https://example.test/a",status:"completed",ended:"1"},{id:"failed",url:"https://example.test/b",status:"failed",ended:"2"},{id:"running",url:"https://example.test/c",status:"running"},{id:"queued",url:"https://example.test/d",status:"queued"}];
    $("filter").value="all";
    selected="completed";
    var archiveActions=[];
    post=async (route,body)=>{archiveActions.push(body.action);if(route!=="/api/control")throw Error("Unexpected route");for(const j of state.jobs)if(finished(j)){if(body.action==="clear-finished")j.archived=true;else delete j.archived;}return {ok:true};};
    get=async route=>route==="/api/state"?state:{log:"Fixture"};`);
  await run('changeActivity()');
  assert.equal(run('currentActivity().length'),2);
  assert.equal(run('clearedActivity().length'),2);
  assert.equal(run('state.jobs.length'),4);
  assert.equal(run('selected'),"queued");
  assert.equal(run('$("doneCount").textContent'),0);
  assert.equal(run('$("clearActivity").disabled'),true);
  run('$("filter").value="history";changeFilter();');
  assert.equal(run('$("clearActivity").textContent'),"Restore cleared");
  assert.equal(run('selected'),"failed");
  await run('changeActivity()');
  assert.equal(run('currentActivity().length'),4);
  assert.equal(run('clearedActivity().length'),0);
  assert.deepEqual(Array.from(run('archiveActions')),["clear-finished","restore-finished"]);
});
test("Network clearing affects only the local browser and preserves server history",async()=>{
  const {run,storage}=renderer(true);
  run(`state.jobs=[{id:"completed",url:"https://example.test/a",status:"completed",ended:"1"},{id:"waiting",url:"https://example.test/b",status:"queued"}];
    $("filter").value="all";
    post=async()=>{throw Error("Network clearing must not post to server");};
    get=async route=>route==="/api/state"?state:{log:"Fixture",files:[]};`);
  await run('changeActivity()');
  assert.equal(run('currentActivity().length'),1);
  assert.equal(run('clearedActivity().length'),1);
  assert.equal(run('state.jobs[0].archived'),undefined);
  assert.deepEqual(JSON.parse(storage.get("ytdforge-cleared-activity")),["completed:1"]);
  run('$("filter").value="history";changeFilter();');
  await run('changeActivity()');
  assert.equal(run('currentActivity().length'),2);
  assert.deepEqual(JSON.parse(storage.get("ytdforge-cleared-activity")),[]);
});
