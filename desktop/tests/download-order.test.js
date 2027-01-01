"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {orderedDownloads,record,marker,legacyCandidates}=require("../download-order");
test("download order uses original queue sequence, exact outputs and old logs, not directory names or completion order",t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"ordered-downloads-"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const base=path.join(root,"downloads");fs.mkdirSync(base);fs.mkdirSync(path.join(base,"nested"));
  const a=path.join(base,"z-first.mp4"),b=path.join(base,"a-second.mp4"),c=path.join(base,"nested","m-third.mp4");
  for(const p of [a,b,c,path.join(base,"Merged-previous.mp4"),path.join(base,"unrelated.mp4")])fs.writeFileSync(p,"fixture");
  const job=(id,status="completed")=>({id,title:id,status,settings:{mode:"video",outDir:"downloads"}});
  const first=job("1"),second=job("2"),third=job("3");
  first.ended="2026-12-31T23:22:00Z";second.ended="2026-12-31T23:20:00Z";third.ended="2026-12-31T23:21:00Z";
  record(first,marker("YTDFORGE_FINAL:"+JSON.stringify(a)),base);
  record(third,c,base);record(third,path.join(root,"outside.mp4"),base);
  const oldB=path.join(root,"old-version","downloads",path.basename(b));
  const logs={"2":'[download] Destination: '+oldB+'\n[Merger] Merging formats into "'+oldB+'"\n'};
  const jobs=[first,second,third,job("missing"),job("waiting","queued"),job("failed","failed")];
  const result=orderedDownloads({jobs,folder:"downloads",resolveFolder:f=>path.resolve(root,f),logFor:j=>logs[j.id]||"",network:false});
  assert.deepEqual(result.entries.map(x=>x.ref),[a,b,c]);
  assert.equal(result.pending,1);assert.equal(result.unsuccessful,1);assert.equal(result.missing[0].id,"missing");
  assert.deepEqual(first.outputFiles,["z-first.mp4"]);assert.deepEqual(third.outputFiles,[path.join("nested","m-third.mp4")]);
  assert.deepEqual(legacyCandidates('[download] Destination: stale.mp4\n[2026] Extracting media\n[download] Destination: fresh.mp4'),["fresh.mp4"]);
});
test("network returns opaque completed video references in submission order and excludes prior media output",()=>{
  const jobs=[{id:"z",status:"completed",settings:{mode:"video"}},{id:"a",status:"completed",settings:{mode:"video"}},{id:"audio",status:"completed",settings:{mode:"audio-best"}}];
  const r=orderedDownloads({jobs,network:true,remoteFiles:j=>[{id:"v",name:j.id+".mp4"},{id:"s",name:j.id+".vtt"}]});
  assert.deepEqual(r.entries.map(x=>x.ref),["d:z:v","d:a:v"]);assert.equal(r.missing.length,0);
});
