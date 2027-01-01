"use strict";
const $=id=>document.getElementById(id);
let state=null, drafts=[], selected=null, busy=false, pollBusy=false, diagBusy=false, lastLog=null, noticeTimer, lastRender="", deliveryKey="", clearingActivity=false;
const defaults={mode:"video",outDir:"downloads",template:"%(title)s.%(ext)s",extra:"",folderPerVideo:true,metadata:false,thumbnail:false,subtitles:false,cookieBrowser:"firefox",cookieMode:"none",cookieFile:""};
const prefs=["mode","outDir","template","extra","folderPerVideo","metadata","thumbnail","subtitles","cookieBrowser"];
function readLocal(k,fallback){try{const native=globalThis.window?.ytdforgeDesktop;return JSON.parse(native?.getPreference?native.getPreference(k):localStorage.getItem(k))??fallback;}catch{return fallback;}}
function local(k,v){try{const native=globalThis.window?.ytdforgeDesktop,raw=JSON.stringify(v);if(native?.setPreference){if(!native.setPreference(k,raw))console.warn("YTDForge preference could not be saved:",k);}else localStorage.setItem(k,raw);}catch{}}
const finishedStatuses=new Set(["completed","failed","cancelled","interrupted"]);
const finished=j=>finishedStatuses.has(j.status);
const historyKey=j=>j.id+":"+String(j.ended||j.status);
let remoteHistory=new Set([].concat(readLocal("ytdforge-cleared-activity",[])).filter(x=>typeof x==="string"));
function cleared(j){return finished(j)&&(state?.network?remoteHistory.has(historyKey(j)):j.archived===true);}
function currentActivity(){return (state?.jobs||[]).filter(j=>!cleared(j));}
function clearedActivity(){return (state?.jobs||[]).filter(cleared);}
function activityControls(){
  const history=$("filter").value==="history",button=$("clearActivity");
  button.textContent=history?"Restore cleared":"Clear finished";
  button.disabled=!state||clearingActivity||(history?!clearedActivity().length:!currentActivity().some(finished));
  button.title=history?"Restore previously cleared jobs to the activity list.":"Hide finished activity. Downloads, logs and folder merge order are kept.";
}
async function changeActivity(){
  if(!state||clearingActivity)return;
  const restore=$("filter").value==="history",items=restore?clearedActivity():currentActivity().filter(finished);
  if(!items.length)return;
  clearingActivity=true;activityControls();
  try{
    if(state.network){
      for(const j of items)if(restore)remoteHistory.delete(historyKey(j));else remoteHistory.add(historyKey(j));
      local("ytdforge-cleared-activity",[...remoteHistory]);
    }else{
      await post("/api/control",{action:restore?"restore-finished":"clear-finished"});
      // The queue is authoritative. Read its new archive flags immediately.
      const updated=await get("/api/state");
      if(state)state=updated;
    }
    $("filter").value="all";$("search").value="";selected=null;lastLog=null;deliveryKey="";lastRender="";
    renderJobs();await refreshLog();await refreshDelivery();
    toast(restore?"Cleared activity restored.":"Finished activity cleared. Files and logs retained.");
  }catch(e){toast(e.message,true);}finally{clearingActivity=false;activityControls();}
}
function settings(){const o={};for(const k of Object.keys(defaults))o[k]=$(k).type==="checkbox"?$(k).checked:$(k).value;if(state?.network)return {mode:o.mode,metadata:o.metadata,thumbnail:o.thumbnail,subtitles:o.subtitles,target:$("target").value};return o;}
function applySettings(s){for(const k of Object.keys(defaults)){if($(k).type==="checkbox")$(k).checked=!!s[k];else $(k).value=s[k];}cookieUI();}
function cookieUI(){$("browserGroup").classList.toggle("hidden",$("cookieMode").value!=="browser");$("fileGroup").classList.toggle("hidden",$("cookieMode").value!=="file");}
function savePrefs(){if(state?.network)return;const s=settings(),p={};for(const k of prefs)p[k]=s[k];local("ytdforge-settings",p);}
applySettings({...defaults,...readLocal("ytdforge-settings",{})});
for(const k of Object.keys(defaults))$(k).addEventListener("change",()=>{cookieUI();savePrefs();});
$("reset").onclick=()=>{applySettings(defaults);savePrefs();toast("Defaults restored.");};
function theme(t){document.documentElement.dataset.theme=t;$("theme").textContent=t==="dark"?"Light mode":"Dark mode";local("ytdforge-theme",t);}
theme(readLocal("ytdforge-theme","dark"));$("theme").onclick=()=>theme(document.documentElement.dataset.theme==="dark"?"light":"dark");
function toast(msg,error=false){const e=$("toast");e.textContent=msg;e.className="toast"+(error?" error":"");clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>e.classList.add("hidden"),error?7000:3800);}
async function get(route){const r=await fetch(route,{cache:"no-store"}),j=await r.json();if(!j.ok)throw Error(j.error||"Request failed");return j;}
async function post(route,body={}){if(!state)throw Error("Server disconnected.");const r=await fetch(route,{method:"POST",headers:{"Content-Type":"application/json","X-YTDForge-Token":state.token},body:JSON.stringify(body)}),j=await r.json();if(!j.ok)throw Error(j.error||"Request failed");return j;}
function valid(raw){const u=new URL(raw.trim());if(!["http:","https:"].includes(u.protocol)||u.username||u.password)throw Error("Enter HTTP(S) media URLs without credentials.");return u.href;}
function urls(){return $("urls").value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean).map(valid);}
function short(u){try{const x=new URL(u);return x.searchParams.has("v")?"YouTube · "+x.searchParams.get("v"):x.hostname+x.pathname;}catch{return u;}}
function element(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;}
function button(text,fn,cls="btn small quiet"){const b=element("button",cls,text);b.onclick=fn;return b;}
function updateDraft(){local("ytdforge-drafts",drafts);$("draftCount").textContent=drafts.length+" URLs ready";const list=$("draftList");list.replaceChildren();if(!drafts.length)list.append(element("div","empty","Add a URL or expand a playlist."));drafts.forEach((item,i)=>{const row=element("div","draft-item"),name=element("span","",item.title||short(item.url));name.title=item.url;row.append(name,button("Remove",()=>{drafts.splice(i,1);updateDraft();}));list.append(row);});controls();}
try{drafts=readLocal("ytdforge-drafts",[]).map(d=>({url:valid(d.url),title:String(d.title||"")})).slice(0,500);}catch{drafts=[];}
function add(items){const seen=new Set(drafts.map(d=>d.url));let n=0;for(const item of items){const u=valid(item.url);if(seen.has(u)||drafts.length>=500)continue;drafts.push({url:u,title:item.title||short(u)});seen.add(u);n++;}updateDraft();return n;}
function busyUI(on){busy=on;controls();}
$("add").onclick=()=>{try{const v=urls();if(!v.length)throw Error("Paste at least one URL.");const n=add(v.map(url=>({url})));$("urls").value="";toast(n+" URL(s) added. Duplicates skipped.");}catch(e){toast(e.message,true);}};
$("clearDraft").onclick=()=>{drafts=[];updateDraft();};
$("playlist").onclick=async()=>{try{const v=urls();if(v.length!==1)throw Error("Paste one playlist or channel URL.");busyUI(true);toast("Reading playlist metadata…");const j=await post("/api/expand",{url:v[0],settings:settings()});const n=add(j.items);$("urls").value="";toast(n+" item(s) added."+ (j.truncated?" First 500 only.":"")+(j.skipped?" "+j.skipped+" unsupported entries skipped.":""));}catch(e){toast(e.message,true);}finally{busyUI(false);}};
$("preview").onclick=async()=>{const box=$("formatsContent");$("formatsDialog").showModal();box.textContent="Reading metadata…";try{const v=urls();if(v.length!==1)throw Error("Paste one URL to preview.");busyUI(true);const j=await post("/api/info",{url:v[0],settings:settings()});renderFormats(box,j);}catch(e){box.textContent=e.message;}finally{busyUI(false);}};
async function submit(items,clear){if(!items.length){toast("Add URLs first.",true);return;}if(state?.paused&&state.jobs.some(j=>j.status==="queued")&&!confirm("This will resume existing waiting downloads as well. Continue?"))return;try{busyUI(true);const j=await post("/api/submit",{items,settings:settings(),concurrency:Number($("concurrency").value),skipDuplicates:$("skipDuplicates").checked});selected=j.ids[0]||selected;lastLog=null;if(clear){drafts=[];updateDraft();}else $("urls").value="";$("previewBox").classList.add("hidden");toast(j.ids.length+" download(s) submitted."+(j.skipped?" "+j.skipped+" duplicate(s) skipped; uncheck duplicate protection to redownload.":""));await poll();}catch(e){toast(e.message,true);}finally{busyUI(false);}}
$("start").onclick=()=>submit(drafts.slice(),true);
$("single").onclick=()=>{try{const v=urls();if(!v.length)throw Error("Paste a URL first.");submit(v.map(url=>({url,title:short(url)})),false);}catch(e){toast(e.message,true);}};
$("open").onclick=()=>action("/api/open",{outDir:$("outDir").value});
$("chooseFolder").onclick=async()=>{try{if(!window.ytdforgeDesktop)throw Error("Native folder picker not available.");const folder=await window.ytdforgeDesktop.chooseFolder();if(folder){$("outDir").value=folder;savePrefs();}}catch(e){toast(e.message,true);}};
async function action(route,b){try{const result=await post(route,b);if(result.nativePath&&window.ytdforgeDesktop)await window.ytdforgeDesktop.openFolder(result.nativePath);await poll();}catch(e){toast(e.message,true);}}
for(const [id,a] of [["pause","pause"],["resume","resume"],["stop","stop"],["cancelQueued","cancel-queued"]])$(id).onclick=()=>action("/api/control",{action:a});
$("concurrency").onchange=()=>action("/api/control",{action:"concurrency",value:Number($("concurrency").value)});
$("clearActivity").onclick=changeActivity;
function changeFilter(){renderJobs();activityControls();refreshLog();refreshDelivery();}
$("filter").onchange=changeFilter;$("search").oninput=changeFilter;
function controls(){
  const connected=!!state,remote=!!state?.network,desktop=!!state?.desktop,ready=connected&&state.tools.ok&&!state.updating&&!state.storageError,active=state?.jobs.filter(j=>["running","stopping"].includes(j.status)).length||0,waiting=state?.jobs.filter(j=>j.status==="queued").length||0;
  $("start").disabled=!ready||busy||!drafts.length;$("single").disabled=!ready||busy;$("preview").disabled=!ready||busy;$("playlist").disabled=!ready||busy;$("add").disabled=busy;$("clearDraft").disabled=busy||!drafts.length;
  $("pause").disabled=!connected||state.paused||!waiting;$("resume").disabled=!ready||!state.paused||!waiting;$("stop").disabled=!connected||!active;$("cancelQueued").disabled=!connected||!waiting;$("open").disabled=!connected||remote;$("closeApp").disabled=!connected||!!active||!!state?.updating||!!state?.mediaBusy;
  $("mediaTools").disabled=!connected;$("mergeFiles").disabled=!connected;$("mediaTools").textContent=state?.mediaBusy?"Media Tools • running":"Media Tools";
  $("localPaths").classList.toggle("hidden",remote);$("advanced").classList.toggle("hidden",remote);$("folderOption").classList.toggle("hidden",remote);
  $("remoteTarget").classList.toggle("hidden",!remote);$("networkNotice").classList.toggle("hidden",!remote);
  for(const id of ["open","showFolder","closeApp","diagnostics"])$(id).classList.toggle("hidden",remote);
  $("chooseFolder").classList.toggle("hidden",!desktop);$("outLabel").textContent=desktop?"Output folder":"Output folder (relative)";
  for(const option of $("concurrency").options)option.disabled=remote&&Number(option.value)>3;
  activityControls();
  $("settingWarning").textContent=!connected?"":!state.tools.ffmpeg.ok?"FFmpeg not detected: standard video downloads use available combined files; MP3 conversion and embedding need FFmpeg.":"";
}
function jobName(j){return j.title||short(j.url);}
function jobStatus(j){return j.status==="running"?(j.phase||"Running"):j.status[0].toUpperCase()+j.status.slice(1);}
function renderJobs(){
  if(!state)return;
  const list=$("jobs"),oldScroll=list.scrollTop,filter=$("filter").value,q=$("search").value.toLowerCase(),all=currentActivity(),pool=filter==="history"?clearedActivity():all;
  const show=pool.filter(j=>(filter==="all"||filter==="history"||filter==="active"&&["queued","running","stopping"].includes(j.status)||filter==="completed"&&j.status==="completed"||filter==="failed"&&["failed","cancelled","interrupted"].includes(j.status))&&(!q||(jobName(j)+" "+j.url).toLowerCase().includes(q))).slice().reverse();
  if(!show.some(j=>j.id===selected)){selected=show[0]?.id||null;lastLog=null;deliveryKey="";}
  const fingerprint=JSON.stringify([all,pool,filter,q,selected,state.paused,state.updating]);if(fingerprint===lastRender)return;lastRender=fingerprint;
  list.replaceChildren();if(!show.length)list.append(element("div","empty",filter==="history"?"No cleared activity.":all.length?"No matching activity.":"Downloads will appear here."));
  for(const j of show){
    const row=element("div","job"+(j.id===selected?" selected":""));row.tabIndex=0;row.setAttribute("role","button");row.setAttribute("aria-label","View log: "+jobName(j));row.onclick=()=>selectJob(j.id);row.onkeydown=e=>{if(e.target===row&&(e.key==="Enter"||e.key===" ")){e.preventDefault();selectJob(j.id);}};
    const name=element("div","job-name",jobName(j));name.title=j.url;
    const actions=element("div","job-actions"),tag=element("span","tag "+j.status,jobStatus(j));actions.append(tag);
    if(["queued","running"].includes(j.status))actions.append(button("Cancel",e=>{e.stopPropagation();action("/api/control",{action:"cancel",id:j.id});}));
    if(["failed","cancelled","interrupted"].includes(j.status))actions.append(button("Retry",e=>{e.stopPropagation();if(state.network){remoteHistory.delete(historyKey(j));local("ytdforge-cleared-activity",[...remoteHistory]);}action("/api/retry",{id:j.id});}));
    const meta=element("div","job-meta",[j.mode,j.error||j.speed,j.eta?"ETA "+j.eta:""].filter(Boolean).join(" · "));meta.title=meta.textContent;
    const percent=element("div","job-meta",Math.round(j.progress||0)+"%");percent.style.textAlign="right";
    row.append(name,actions,meta,percent);const p=element("div","progress"),fill=element("div");fill.style.width=Math.max(0,Math.min(100,j.progress||0))+"%";p.append(fill);row.append(p);list.append(row);
  }
  list.scrollTop=oldScroll;
  $("activeCount").textContent=all.filter(j=>["running","stopping"].includes(j.status)).length;$("pendingCount").textContent=all.filter(j=>j.status==="queued").length;$("doneCount").textContent=all.filter(j=>j.status==="completed").length;$("failedCount").textContent=all.filter(j=>["failed","cancelled","interrupted"].includes(j.status)).length;
  $("queueState").textContent=state.updating?"Updating tools":state.paused?"Paused":all.some(j=>["queued","running","stopping"].includes(j.status))?"Running":"Idle";
  $("queueState").className="tag"+(!state.paused?" running":"");
}
function selectJob(id){selected=id;lastLog=null;deliveryKey="";renderJobs();refreshLog();refreshDelivery();}
function byteSize(n){return n>=1073741824?(n/1073741824).toFixed(2)+" GB":n>=1048576?(n/1048576).toFixed(1)+" MB":Math.ceil(n/1024)+" KB";}
async function refreshDelivery(){
  const job=state?.jobs.find(j=>j.id===selected),box=$("deliveryBox");
  if(!state?.network||job?.status!=="completed"){box.classList.add("hidden");deliveryKey="";return;}
  box.classList.remove("hidden");const key=job.id+":"+job.ended;
  if(deliveryKey===key)return;deliveryKey=key;$("deliveryStatus").textContent="Checking files…";const list=$("deliveryFiles");list.replaceChildren();
  try{
    const j=await get("/api/job/"+job.id+"/files");if(deliveryKey!==key)return;
    $("deliveryStatus").textContent=job.target==="client"?"Save to this computer":"Stored on server";
    if(!j.files.length)list.append(element("div","empty","Files are no longer available on the server."));
    for(const f of j.files){const row=element("div","draft-item"),name=element("span","",f.name+" · "+byteSize(f.size));name.title=f.name;const link=element("a","btn small primary","Save file");link.href="/api/job/"+job.id+"/files/"+f.id;link.setAttribute("download",f.name);row.append(name,link);list.append(row);}
  }catch(e){if(deliveryKey===key){$("deliveryStatus").textContent=e.message;deliveryKey="";}}
}
async function refreshLog(){
  if(!state)return;const job=state.jobs.find(j=>j.id===selected);
  if(!job){$("saveLog").disabled=true;$("showFolder").disabled=true;$("selectedTitle").textContent="No job selected";$("log").textContent="Select an activity item to see its complete output.";return;}
  $("saveLog").disabled=false;$("showFolder").disabled=false;$("selectedTitle").textContent=jobName(job)+" · "+jobStatus(job);const id=job.id;
  try{const j=await get("/api/job/"+id+"/log");if(selected!==id)return;if(j.log!==lastLog){const box=$("log"),atBottom=box.scrollHeight-box.scrollTop-box.clientHeight<30;box.textContent=j.log||"Waiting for job output…";if(atBottom||lastLog===null)box.scrollTop=box.scrollHeight;lastLog=j.log;}}catch(e){if(selected===id)$("log").textContent=e.message;}
}
$("saveLog").onclick=()=>{if(selected)location.href="/api/job/"+selected+"/log?download=1";};
$("showFolder").onclick=()=>{const j=state?.jobs.find(j=>j.id===selected);if(j)action("/api/open",{outDir:j.outDir});};
async function poll(){
  if(pollBusy)return;pollBusy=true;
  try{const prev=state;state=await get("/api/state");$("appVersion").textContent=state.version+" "+(state.desktop?"Desktop":"Web");$("footerVersion").textContent="YTDForge "+state.version+" "+(state.desktop?"Desktop":"Web")+" · ForgeAF";const t=state.tools;$("health").textContent=t.ok?"yt-dlp "+t.version+" · "+(t.ffmpeg.ok?"FFmpeg ready":"FFmpeg missing"):(state.network?"yt-dlp missing · contact server operator":"yt-dlp missing · run Diagnostics");$("health").title=(t.path||"")+" | "+(t.runtime?[t.runtime.name,t.runtime.version].filter(Boolean).join(" "):"No JavaScript runtime")+" | "+(t.warnings||[]).join(" ");$("health").className="health "+(t.ok&&!t.warnings?.length?"good":"bad");if(!prev||prev.concurrency!==state.concurrency)$("concurrency").value=String(state.concurrency);renderJobs();controls();await refreshLog();await refreshDelivery();if(state.storageError)toast(state.storageError,true);if($("diag").open)await diagnostics();}catch(e){state=null;$("health").textContent="Server disconnected";$("health").className="health bad";controls();}finally{pollBusy=false;}
}
let report;
async function diagnostics(){if(diagBusy)return;diagBusy=true;try{report=await get("/api/diagnostics");const t=report.tools,c=$("diagContent");c.replaceChildren();for(const [label,value] of [["Application","YTDForge "+report.version],["Platform",t.platform+" "+t.arch+" · Node "+t.node],["yt-dlp",t.ok?t.version+" · "+(t.managed?"managed":"external")+" · "+t.path:"Not available"],["JavaScript runtime",t.runtime?[t.runtime.name,t.runtime.version,t.runtime.source,t.runtime.path].filter(Boolean).join(" · "):"Not available"],["FFmpeg",t.ffmpeg.ok?t.ffmpeg.version:"Not available"],["FFprobe",t.ffprobe?.ok?t.ffprobe.version:"Not available"],["Storage root",report.root],["Tool status",report.updateMessage||"Ready"],["Warnings",t.warnings?.join(" ")||"None"],["Queue storage",report.storageError||"OK"]]){const line=element("div","diag-line");line.append(element("strong","",label+": "),document.createTextNode(value));c.append(line);}$("toolLog").textContent=report.toolLog||"No tool output yet.";$("appLog").textContent=report.appLog||"No application output yet.";$("repairTools").disabled=report.updating||report.active>0||state?.mediaBusy;$("updateTools").disabled=report.updating||report.active>0||state?.mediaBusy;$("refreshTools").disabled=report.updating||report.active>0;}catch(e){toast(e.message,true);}finally{diagBusy=false;}}
$("diagnostics").onclick=()=>{$("diag").showModal();diagnostics();};$("closeDiag").onclick=()=>$("diag").close();
$("repairTools").onclick=()=>{if(confirm("Repair managed dependencies in the application tools folder?"))action("/api/tools/update",{repair:true});};
$("refreshTools").onclick=()=>action("/api/tools/refresh",{});$("updateTools").onclick=()=>action("/api/tools/update",{});
$("saveDiag").onclick=()=>{if(!report)return;const blob=new Blob([JSON.stringify(report,null,2)],{type:"application/json"}),a=element("a");a.href=URL.createObjectURL(blob);a.download="YTDForge-diagnostics.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);};
$("closeApp").onclick=async()=>{if(!confirm("Close YTDForge? Waiting jobs will remain saved."))return;try{if(state?.desktop&&window.ytdforgeDesktop){await window.ytdforgeDesktop.close();return;}await post("/api/shutdown");toast("YTDForge closed. You can close this tab.");}catch(e){toast(e.message,true);}};
// Studio controls are opened on demand, leaving the dashboard uncluttered.
$("skipDuplicates").checked=readLocal("ytdforge-skip-duplicates",true)!==false;
$("skipDuplicates").onchange=()=>local("ytdforge-skip-duplicates",$("skipDuplicates").checked);
$("formatsClose").onclick=()=>$("formatsDialog").close();
function renderFormats(box,j){
  box.replaceChildren(element("h2","",j.title),element("p","hint",[j.uploader,j.duration?"Duration: "+j.duration:"",j.extractor].filter(Boolean).join(" · ")));
  const rows=j.formats||[];
  if(!rows.length){box.append(element("p","hint","No individual formats were reported."));return;}
  const table=element("table","format-table"),head=element("thead"),tr=element("tr");
  for(const label of ["ID","Container","Resolution / FPS","Video codec","Audio codec","Size","Note"])tr.append(element("th","",label));head.append(tr);table.append(head);
  const body=element("tbody");
  for(const f of rows){const r=element("tr");for(const value of [f.id,f.ext,[f.resolution||(f.width&&f.height?f.width+"×"+f.height:""),f.fps?f.fps+" fps":""].filter(Boolean).join(" · "),f.vcodec,f.acodec,f.size?(f.estimated?"≈ ":"")+byteSize(f.size):"Unknown",f.drm?"DRM protected":f.note])r.append(element("td","",String(value??"—")));body.append(r);}
  table.append(body);box.append(element("p","hint",rows.length+" available format entries · estimates may change."),table);
}
let siteEntries=[];
function renderSites(){
  const q=$("sitesSearch").value.trim().toLowerCase(),matches=siteEntries.filter(s=>(s.name+" "+s.description).toLowerCase().includes(q));
  const box=$("sitesList");box.replaceChildren();
  for(const s of matches.slice(0,500)){const line=element("div","site-line");line.append(element("strong","",s.name),element("span","hint",s.description));box.append(line);}
  if(!matches.length)box.append(element("div","empty","No matching extractors."));
  if(matches.length>500)box.append(element("div","hint","Showing 500 of "+matches.length+" matches. Narrow your search."));
}
async function loadSites(refresh=false){
  $("sitesStatus").textContent="Reading installed yt-dlp extractors…";try{const j=await get("/api/sites"+(refresh?"?refresh=1":""));siteEntries=j.sites;$("sitesStatus").textContent="yt-dlp "+j.version+" · "+j.count+" extractor entries"+(j.network?" · Network mode: YouTube only":"");renderSites();}catch(e){$("sitesStatus").textContent=e.message;}
}
$("sitesOpen").onclick=()=>{$("sitesDialog").showModal();$("sitesURL").value=$("urls").value.split(/\r?\n/)[0];loadSites();};
$("sitesClose").onclick=()=>$("sitesDialog").close();$("sitesRefresh").onclick=()=>loadSites(true);$("sitesSearch").oninput=renderSites;
$("sitesCheck").onclick=async()=>{const box=$("sitesCheckResult");$("sitesCheck").disabled=true;box.textContent="Checking metadata…";try{const j=await post("/api/info",{url:valid($("sitesURL").value),settings:settings()});renderFormats(box,j);}catch(e){box.textContent="Could not verify this URL: "+e.message;}finally{$("sitesCheck").disabled=false;}};
const profileDefaults=[{name:"Best quality video",data:{mode:"video"}},{name:"Compatible MP4",data:{mode:"video-compatible"}},{name:"Mobile 720p",data:{mode:"video-720"}},{name:"MP3 audio",data:{mode:"audio-mp3"}}];
let profileContext=null;
function openProfiles({title,key,builtins,capture,apply,hint}){
  profileContext={key,builtins,capture,apply};$("profilesTitle").textContent=title;$("profilesHint").textContent=hint;$("profilesName").value="";renderProfiles();$("profilesDialog").showModal();
}
function customProfiles(){const v=readLocal(profileContext.key,[]);return Array.isArray(v)?v.filter(p=>p&&typeof p.name==="string"&&p.data&&typeof p.data==="object").slice(0,50):[];}
function renderProfiles(){
  const s=$("profilesSelect");s.replaceChildren();
  [...profileContext.builtins,...customProfiles()].forEach((p,i)=>{const option=element("option","",p.name+(i<profileContext.builtins.length?" (built-in)":""));option.value=String(i);s.append(option);});$("profilesDelete").disabled=true;
}
$("profilesSelect").onchange=()=>$("profilesDelete").disabled=Number($("profilesSelect").value)<profileContext.builtins.length;
$("profilesClose").onclick=()=>$("profilesDialog").close();
$("profilesApply").onclick=()=>{const p=[...profileContext.builtins,...customProfiles()][Number($("profilesSelect").value)];if(p){profileContext.apply(p.data);$("profilesDialog").close();}};
$("profilesSave").onclick=()=>{const name=$("profilesName").value.trim();if(!name)return;const all=customProfiles(),index=all.findIndex(p=>p.name===name);if(index<0&&all.length>=50){$("profilesHint").textContent="Maximum 50 custom profiles.";return;}if(index>=0&&!confirm("Replace this profile?"))return;const entry={name,data:profileContext.capture()};if(index>=0)all[index]=entry;else all.push(entry);local(profileContext.key,all);renderProfiles();$("profilesSelect").value=String(profileContext.builtins.length+(index>=0?index:all.length-1));$("profilesDelete").disabled=false;$("profilesHint").textContent="Saved "+name+".";};
$("profilesDelete").onclick=()=>{const i=Number($("profilesSelect").value)-profileContext.builtins.length,all=customProfiles();if(i<0||!all[i]||!confirm("Delete this saved profile?"))return;all.splice(i,1);local(profileContext.key,all);renderProfiles();};
$("downloadProfiles").onclick=()=>openProfiles({title:"Download profiles",key:"ytdforge-download-profiles",builtins:profileDefaults,capture:()=>{const s=settings(),o={};for(const k of ["mode","folderPerVideo","metadata","thumbnail","subtitles","template","outDir"])if(k in s)o[k]=s[k];return o;},apply:data=>{for(const k of ["mode","folderPerVideo","metadata","thumbnail","subtitles","template","outDir"])if(k in data){if($(k).type==="checkbox")$(k).checked=!!data[k];else $(k).value=data[k];}savePrefs();toast("Download profile applied.");},hint:"Profiles never store cookies or custom command flags."});
async function openPlayer(ref,onTrim){
  const dialog=$("playerDialog"),host=$("playerHost");host.replaceChildren();$("playerName").textContent="";$("playerStatus").textContent="Preparing preview…";$("playerRange").textContent="";$("playerTrim").classList.add("hidden");dialog.showModal();
  let player=null,begin=null,end=null;
  const close=()=>{if(player){player.pause();player.removeAttribute("src");player.load();}host.replaceChildren();};
  dialog.onclose=close;$("playerClose").onclick=()=>dialog.close();
  try{const r=await post("/api/media/preview",{ref});if(!dialog.open)return;player=element(r.type.startsWith("audio/")?"audio":"video","studio-player");player.controls=true;player.preload="metadata";player.src=r.url;host.append(player);$("playerName").textContent=r.name;$("playerStatus").textContent="Use the player timeline to seek. Browser codec support varies.";player.onerror=()=>$("playerStatus").textContent="This browser cannot play the source codec. Convert to compatible MP4 or MP3 first.";
    if(onTrim&&r.type.startsWith("video/")){$("playerTrim").classList.remove("hidden");const show=()=>{$("playerRange").textContent="Start: "+(begin===null?"—":begin.toFixed(3))+" s · End: "+(end===null?"—":end.toFixed(3))+" s";$("playerApply").disabled=begin===null||end===null||end<=begin;};show();$("playerStart").onclick=()=>{begin=player.currentTime;show();};$("playerEnd").onclick=()=>{end=player.currentTime;show();};$("playerApply").onclick=()=>{if(begin===null||end===null||end<=begin)return;onTrim(begin,end);dialog.close();};}
  }catch(e){$("playerStatus").textContent=e.message;}
}
updateDraft();poll();setInterval(poll,1200);
