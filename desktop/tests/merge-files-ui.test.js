"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const src=fs.readFileSync(path.join(__dirname,"../public/media.js"),"utf8");
test("Merge video files shortcut loads download order with explicit confirmation and creates a visibly named output",async()=>{
  const nodes=new Map(),calls=[];let completed=false,confirmNext=true,inspectFails=false;
  const fixture=[{ref:"/portable/downloads/a/one.mp4",name:"a/one.mp4",size:123},{ref:"/portable/downloads/b/two.mp4",name:"b/two.mp4",size:456}];
  function node(tag){return {
    tag,value:"",checked:false,disabled:false,textContent:"",children:[],style:{},scrollTop:0,open:false,
    classList:{toggle(){},add(){},remove(){}},setAttribute(){},
    append(...children){this.children.push(...children);if(this.tag==="select"&&!this.value&&children.length)this.value=children[0].value;},
    replaceChildren(...children){this.children=children;if(this.tag==="select")this.value=children[0]?.value||"";},
    showModal(){this.open=true;},close(){this.open=false;},
    get options(){return this.children;},get selectedOptions(){return this.children.filter(o=>o.value===this.value);}
  };}
  function m(id){if(!nodes.has(id))nodes.set(id,node(id==="mediaFormat"?"select":"div"));return nodes.get(id);}
  m("outDir").value="downloads";
  const ctx=vm.createContext({
    document:{getElementById:m,createElement:node},state:{network:false,desktop:false},
    confirm:()=>confirmNext,setTimeout(){},clearTimeout(){},setInterval(){},
    get:async route=>{
      if(route==="/api/media/state")return {ready:true,busy:false,network:false,jobs:completed?[{id:"merged-job",status:"completed",label:"Merge video files",output:"/portable/downloads/"+calls.find(c=>c.route==="/api/media/start").body.outputName+".mp4",progress:100}]:[]};
      if(route.endsWith("/log"))return {log:"Completed"};
      throw Error("Unexpected get: "+route);
    },
    post:async(route,body)=>{
      calls.push({route,body});
      if(route==="/api/media/download-order")return {entries:[fixture[1],fixture[0]],missing:[],pending:0,unsuccessful:0,duplicate:0};
      if(route==="/api/media/list")return {network:false,dir:"/portable/downloads",entries:fixture};
      if(route==="/api/media/inspect"){if(inspectFails)throw Error("Output unavailable");return {info:{streams:[{type:"video",codec:"h264"},{type:"audio",codec:"aac"}]}};}
      if(route==="/api/media/start"){completed=true;return {id:"merged-job"};}
      throw Error("Unexpected post: "+route);
    }
  });
  vm.runInContext(src,ctx);
  await m("mergeFiles").onclick();
  assert.equal(m("mediaDialog").open,true);
  assert.equal(m("mediaOperation").value,"join");
  assert.equal(m("mediaFormat").value,"mp4");
  assert.equal(m("mediaOutput").value,"downloads");
  assert.equal(m("mediaJoinMode").value,"auto");
  assert.equal(m("mediaResolution").value,"0");
  assert.equal(m("mediaRun").textContent,"Merge video files");
  assert.equal(m("mediaRun").disabled,false);
  assert.equal(calls[0].route,"/api/media/download-order");
  assert.equal(calls[0].body.dir,"downloads");
  assert.equal(calls.some(c=>c.route==="/api/media/start"),false);
  assert.equal(m("mediaSelected").children.length,2);
  await m("mediaRun").onclick();
  const req=calls.find(c=>c.route==="/api/media/start").body;
  assert.equal(req.operation,"join");assert.deepEqual(Array.from(req.inputs),[fixture[1].ref,fixture[0].ref]);
  assert.equal(req.format,"mp4");assert.match(req.outputName,/^Merged-/);assert.equal(req.outputDir,"downloads");assert.equal(req.joinMode,"auto");
  assert.match(m("mediaResultPath").textContent,/Completed file: \/portable\/downloads\/Merged-.*\.mp4/);
  const reuse=m("mediaResultActions").children.find(b=>b.textContent==="Use result as input");
  assert.ok(reuse);
  confirmNext=false;await reuse.onclick();
  assert.equal(m("mediaSelected").children.length,2);
  assert.equal(calls.filter(c=>c.route==="/api/media/inspect").length,0);
  confirmNext=true;inspectFails=true;await reuse.onclick();
  assert.equal(m("mediaSelected").children.length,2);
  assert.match(m("mediaMessage").textContent,/Output unavailable/);
  inspectFails=false;await reuse.onclick();
  assert.equal(m("mediaSelected").children.length,1);
  assert.equal(m("mediaOperation").value,"video");
  assert.equal(m("mediaFormat").value,"mp4");
  assert.equal(m("mediaRun").textContent,"Convert video");
  assert.equal(m("mediaRun").disabled,false);
  assert.match(m("mediaName").value,/^Processed-Merged-/);
  assert.notEqual(m("mediaName").value,req.outputName);
  assert.equal(calls.filter(c=>c.route==="/api/media/start").length,1,"reuse does not process automatically");
  m("mediaOperation").value="join";m("mediaOperation").onchange();
  assert.equal(m("mediaRun").disabled,true);
  assert.match(m("mediaOperationHint").textContent,/Only one input selected/);
  m("mediaOperation").value="trim";m("mediaOperation").onchange();
  assert.equal(m("mediaRun").textContent,"Trim video");
  assert.equal(m("mediaRun").disabled,false);
  m("mediaStart").value="1";m("mediaEnd").value="2";
  await m("mediaRun").onclick();
  const next=calls.filter(c=>c.route==="/api/media/start")[1].body;
  assert.equal(next.operation,"trim");
  assert.deepEqual(Array.from(next.inputs),["/portable/downloads/"+req.outputName+".mp4"]);
  assert.notEqual(next.outputName,req.outputName);

});

test("Remote output reuse chooses audio conversion and keeps the opaque server reference",async()=>{
  const nodes=new Map(),calls=[];
  function node(tag){return {tag,value:"",checked:false,disabled:false,textContent:"",children:[],style:{},scrollTop:0,open:false,
    classList:{toggle(){},add(){},remove(){}},setAttribute(){},
    append(...children){this.children.push(...children);if(this.tag==="select"&&!this.value&&children.length)this.value=children[0].value;},
    replaceChildren(...children){this.children=children;if(this.tag==="select")this.value=children[0]?.value||"";},
    showModal(){this.open=true;},close(){this.open=false;},
    get options(){return this.children;},get selectedOptions(){return this.children.filter(o=>o.value===this.value);}
  };}
  function m(id){if(!nodes.has(id))nodes.set(id,node(id==="mediaFormat"?"select":"div"));return nodes.get(id);}
  const job={id:"remote-job",operation:"audio",status:"completed",label:"Convert audio",output:"audio.wav",progress:100};
  const ctx=vm.createContext({
    document:{getElementById:m,createElement:node},state:{network:true,desktop:false},confirm:()=>true,setTimeout(){},clearTimeout(){},setInterval(){},
    get:async route=>{
      if(route==="/api/media/state")return {ready:true,busy:false,network:true,jobs:[job]};
      if(route.endsWith("/files"))return {files:[{id:"file-id",name:"audio.wav"},{id:"still-id",name:"frame.png"}]};
      if(route.endsWith("/log"))return {log:"Completed"};
      throw Error("Unexpected get: "+route);
    },
    post:async(route,body)=>{
      calls.push({route,body});
      if(route==="/api/media/list")return {network:true,entries:[]};
      if(route==="/api/media/inspect")return {info:{streams:[{type:"video",attachedPicture:true},{type:"audio",codec:"pcm_s16le"}]}};
      if(route==="/api/media/start")return {id:"remote-next"};
      throw Error("Unexpected post: "+route);
    }
  });
  vm.runInContext(src,ctx);
  await m("mediaTools").onclick();
  const buttons=m("mediaResultActions").children.filter(b=>b.textContent==="Use result as input");
  assert.equal(buttons.length,2);assert.equal(buttons[1].disabled,true);
  await buttons[0].onclick();
  assert.equal(m("mediaOperation").value,"audio");
  assert.equal(m("mediaFormat").value,"wav");
  assert.equal(m("mediaRun").disabled,false);
  assert.equal(m("mediaRun").textContent,"Convert audio");
  assert.match(m("mediaName").value,/^Processed-audio-/);
  assert.equal(calls.find(c=>c.route==="/api/media/inspect").body.ref,"m:remote-job:file-id");
  assert.equal(calls.some(c=>c.route==="/api/media/start"),false);
  await m("mediaRun").onclick();
  const started=calls.find(c=>c.route==="/api/media/start").body;
  assert.equal(started.operation,"audio");assert.deepEqual(Array.from(started.inputs),["m:remote-job:file-id"]);
});
