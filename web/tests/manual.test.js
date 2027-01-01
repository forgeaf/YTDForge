"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm"),os=require("node:os"),net=require("node:net");
const {spawn}=require("node:child_process");
const root=path.join(__dirname,".."),pub=path.join(root,"public");
const manifest=JSON.parse(fs.readFileSync(path.join(pub,"manual","manifest.json")));
test("complete PDF manual, internal anchors and page assets",()=>{
 assert.equal(manifest.pages.length,27);
 assert.ok(manifest.pages[1].links.length>=25);
 for (const [i,p] of manifest.pages.entries()) {
   assert.equal(p.page,i+1); assert.ok(p.text.length>100); assert.ok(p.title);
   const png=fs.readFileSync(path.join(pub,"manual","page-"+String(p.page).padStart(2,"0")+".png"));
   assert.equal(png.subarray(1,4).toString(),"PNG");
   for (const l of p.links) {
     assert.ok(l.page>=1&&l.page<=27);
     assert.ok(l.rect.every(x=>Number.isFinite(x)&&x>=0&&x<=100));
     assert.ok(l.rect[0]+l.rect[2]<=100.01&&l.rect[1]+l.rect[3]<=100.01);
   }
 }
 assert.equal(fs.readFileSync(path.join(pub,"manual","YTDForge-User-Manual.pdf")).subarray(0,5).toString(),"%PDF-");
 const html=fs.readFileSync(path.join(pub,"index.html"),"utf8");
 assert.match(html,/id="manualOpen"/);assert.match(html,/<dialog id="manualDialog"/);
 assert.match(html,/src="\/manual.js"/);assert.match(html,/download="YTDForge-1.1.0-User-Manual.pdf"/);
});
test("manual overlay opens, follows PDF links, searches, zooms, changes mode, closes and reopens",async()=>{
 const nodes=new Map();
 function stub(){return {events:{},children:[],style:{},value:"",attributes:{},hidden:false,disabled:false,open:false,scrollTop:0,scrollLeft:0,clientHeight:700,addEventListener(k,f){this.events[k]=f;},setAttribute(k,v){this.attributes[k]=v;},replaceChildren(){this.children=[];},append(n){this.children.push(n);},showModal(){this.open=true;},close(){this.open=false;}};}
 const $=id=>{if(!nodes.has(id))nodes.set(id,stub());return nodes.get(id);};
 let fetches=0;
 vm.runInNewContext(fs.readFileSync(path.join(pub,"manual.js"),"utf8"),{document:{getElementById:$,createElement:stub},fetch:async r=>{assert.equal(r,"/manual/manifest.json");fetches++;return {ok:true,json:async()=>manifest};}});
 await $("manualOpen").events.click();assert.equal($("manualDialog").open,true);
 assert.equal($("manualPage").textContent,"Page 1 / 27");assert.equal($("manualPrev").disabled,true);
 $("manualLinks").children.find(n=>n.title==="Go to Quick start: download").events.click();assert.equal($("manualPage").textContent,"Page 3 / 27");
 $("manualPrev").events.click();$("manualPrev").events.click();
 $("manualLinks").children.find(n=>n.title==="Go to Contents").events.click();assert.equal($("manualPage").textContent,"Page 2 / 27");
 $("manualLinks").children[0].events.click();assert.equal($("manualPage").textContent,"Page 3 / 27");
 $("manualNext").events.click();assert.equal($("manualImage").src,"/manual/page-04.png");
 $("manualSearch").value="diagnostics";$("manualSearch").events.input();assert.ok($("manualContents").children.length>0);
 $("manualContents").children.find(n=>n.textContent.startsWith("16")).events.click();
 assert.equal($("manualPage").textContent,"Page 16 / 27");
 $("manualTextToggle").events.click();assert.equal($("manualText").hidden,false);assert.equal($("manualPaper").hidden,true);
 $("manualTextToggle").events.click();$("manualPlus").events.click();assert.equal($("manualPaper").style.width,"115%");
 $("manualFit").events.click();assert.equal($("manualPaper").style.width,"100%");
 $("manualFitPage").events.click();assert.equal($("manualPaper").style.maxWidth,"519px");
 $("manualClose").events.click();assert.equal($("manualDialog").open,false);
 await $("manualOpen").events.click();assert.equal(fetches,1);assert.equal($("manualPage").textContent,"Page 16 / 27");
 $("manualSearch").value="network & reusable settings";$("manualSearch").events.input();$("manualContents").children.find(n=>n.textContent.startsWith("27")).events.click();
 assert.equal($("manualPage").textContent,"Page 27 / 27");assert.equal($("manualNext").disabled,true);
});
test("documentation HTTP routes serve intact assets behind network authentication",{skip:process.platform==="win32",timeout:15000},async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ytdforge-manual-"));
 const port=await new Promise(r=>{const s=net.createServer();s.listen(0,"127.0.0.1",()=>{const p=s.address().port;s.close(()=>r(p));});});
 const origin="http://127.0.0.1:"+port,password="manual-test-password-strong",auth="Basic "+Buffer.from("ytdforge:"+password).toString("base64"),mock=path.join(__dirname,"mock-tool.js");
 const child=spawn(process.execPath,[path.join(root,"server.js")],{env:{...process.env,PORT:String(port),YTDFORGE_DATA_ROOT:dir,YTDFORGE_NETWORK:"1",YTDFORGE_NET_ORIGIN:origin,YTDFORGE_NET_PASSWORD:password,YTDFORGE_TRUSTED_NETWORK_HTTP:"1",YTDLP_PATH:mock,YTDLP_DENO_PATH:mock,FFMPEG_PATH:mock},stdio:"ignore"});
 t.after(async()=>{if(child.exitCode===null){child.kill();await new Promise(r=>child.once("exit",r));}fs.rmSync(dir,{recursive:true,force:true});});
 const get=route=>fetch(origin+route,{headers:{Authorization:auth}});
 let response;
 for(let i=0;i<80;i++){try{response=await get("/manual/manifest.json");if(response.ok)break;}catch{}await new Promise(r=>setTimeout(r,80));}
 assert.equal(response.status,200);assert.equal((await response.json()).pages.length,27);
 const pdf="/manual/YTDForge-User-Manual.pdf";
 assert.equal((await fetch(origin+pdf)).status,401);
 response=await get(pdf);assert.equal(response.headers.get("content-type"),"application/pdf");assert.match(response.headers.get("content-disposition"),/attachment/);
 assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0,5).toString(),"%PDF-");
 for(let n=1;n<=27;n++){response=await get("/manual/page-"+String(n).padStart(2,"0")+".png");assert.equal(response.status,200);assert.equal(response.headers.get("content-type"),"image/png");assert.equal(Buffer.from(await response.arrayBuffer()).subarray(1,4).toString(),"PNG");}
 assert.equal((await get("/manual.js")).status,200);
 assert.equal((await get("/manual/page-28.png")).status,404);
});
