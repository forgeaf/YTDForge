"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os"),http=require("node:http"),crypto=require("node:crypto"),{spawnSync,spawn}=require("node:child_process");
test("portable FFmpeg installer verifies archive, installs pair and preserves pair on bad checksum",{skip:process.platform!=="linux"||process.arch!=="x64",timeout:30000},async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"ytdforge-bootstrap-")),fixture=path.join(root,"fixture"),bin=path.join(fixture,"build","bin");fs.mkdirSync(bin,{recursive:true});
  for(const tool of ["ffmpeg","ffprobe"])fs.writeFileSync(path.join(bin,tool),"#!/bin/sh\necho "+tool+" version fixture\n",{mode:0o755});
  const asset="ffmpeg-n8.1-latest-linux64-gpl-8.1.tar.xz",archive=path.join(root,asset);
  assert.equal(spawnSync("tar",["-cJf",archive,"-C",fixture,"build"]).status,0);
  const data=fs.readFileSync(archive),sum=crypto.createHash("sha256").update(data).digest("hex");let bad=false;
  const server=http.createServer((req,res)=>{if(req.url.endsWith("checksums.sha256"))res.end((bad?"0".repeat(64):sum)+"  "+asset+"\n");else if(req.url.endsWith(asset))res.end(data);else{res.writeHead(404);res.end();}});
  await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(()=>{server.close();fs.rmSync(root,{recursive:true,force:true});});
  const bootstrap=path.join(__dirname,"..","bootstrap-tools.js"),env={...process.env,YTDFORGE_DATA_ROOT:root,YTDL_BOOTSTRAP_FFMPEG_BASE:"http://127.0.0.1:"+server.address().port};
  const install=()=>new Promise(resolve=>{const cp=spawn(process.execPath,["-e","require("+JSON.stringify(bootstrap)+").installFFmpeg().catch(e=>{console.error(e.message);process.exitCode=1})"],{env,stdio:"ignore"});cp.on("exit",resolve);});
  assert.equal(await install(),0);const target=path.join(root,"tools","ffmpeg"),before=fs.readFileSync(target);assert.ok(fs.existsSync(path.join(root,"tools","ffprobe")));bad=true;assert.equal(await install(),1);assert.deepEqual(fs.readFileSync(target),before);
});
