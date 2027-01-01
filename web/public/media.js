"use strict";
(() => {
  const m=id=>document.getElementById(id);
  const el=(name,cls,value)=>{const e=document.createElement(name);if(cls)e.className=cls;if(value!==undefined)e.textContent=value;return e;};
  const btn=(label,fn,cls="btn small")=>{const e=el("button",cls,label);e.onclick=fn;return e;};
  const spec={
    join:{formats:["mp4","mkv","mov","webm","avi"],min:2,max:500,hint:"Join clips in order. Automatic uses lossless concat when compatible; otherwise re-encodes."},
    merge:{formats:["mp4","mkv","mov","webm","avi","ts"],min:2,max:2,hint:"First input supplies video; second provides audio. Stream copy preserves quality. Re-encode only if the container or codecs are incompatible."},
    video:{formats:["mp4","mkv","webm","avi","mov"],min:1,max:1,hint:"Convert, resize or compress a video using quality and resolution settings."},
    audio:{formats:["mp3","m4a","wav","flac","ogg","opus"],min:1,max:1,hint:"Convert an existing audio file or extract audio from video."},
    remux:{formats:["mp4","mkv","webm","avi","mov","ts"],min:1,max:1,hint:"Change the container without re-encoding audio or video. Incompatible codecs will fail rather than be silently converted."},
    trim:{formats:["mp4","mkv","webm","avi","mov"],min:1,max:1,hint:"Enter a start and end time. Stream-copy trimming is keyframe-limited. Enable re-encoding for accurate cuts."},
    mute:{formats:["mp4","mkv","mov","webm","avi","ts"],min:1,max:1,hint:"Copy the video stream into a new file without audio."},
    track:{formats:["mka"],min:1,max:1,hint:"Extract the first audio stream unchanged into a Matroska audio container."},
    frame:{formats:["png","jpg"],min:1,max:1,hint:"Save one image at your selected timestamp."},
    normalize:{formats:["mp3","m4a","wav","flac","ogg","opus"],min:1,max:1,hint:"Normalize perceived audio loudness to approximately −16 LUFS, then export to the selected format."}
  };
  let messageTimer;
  let inputs=[], orderMissing=[], orderBusy=false, reuseBusy=false, parent=null, mediaState=null, selectedJob=null, listingBusy=false,polling=false,submitBusy=false,logCache=null,jobFingerprint="",resultKey="";
  function message(text,bad=false){const box=m("mediaMessage");box.textContent=text;box.className="notice"+(bad?" media-error":"");clearTimeout(messageTimer);messageTimer=setTimeout(()=>box.classList.add("hidden"),bad?9000:4500);}
  function error(e){message(e?.message||String(e),true);}
  function fileSize(n){if(n==null)return "";return n>=1073741824?(n/1073741824).toFixed(2)+" GB":n>=1048576?(n/1048576).toFixed(1)+" MB":Math.ceil(n/1024)+" KB";}
  function basename(p){return String(p).split(/[\\/]/).pop()||String(p);}
  function add(ref,name){if(!ref)return;if(inputs.length>=500){message("Maximum 500 selected input files.",true);return;}inputs.push({ref,name:name||basename(ref)});renderInputs();}
  const actionNames={join:"Merge video files",merge:"Combine video + audio",video:"Convert video",audio:"Convert audio",remux:"Remux container",trim:"Trim video",mute:"Remove audio",track:"Extract audio track",frame:"Extract still frame",normalize:"Normalize audio"};
  const isStillImage=name=>/\.(png|jpe?g)$/i.test(name);
  function freshName(name){
    const stem=basename(name).replace(/\.[^.]+$/,"").replace(/[\\/<>:"|?*\x00-\x1f]/g,"-").replace(/[. ]+$/g,"").slice(0,62)||"Media";
    return "Processed-"+stem+"-"+new Date().toISOString().replace(/[:.]/g,"-");
  }
  async function useResult(ref,name){
    if(reuseBusy||submitBusy||orderBusy||mediaState?.busy){message("Wait for the current processing or inspection to finish.",true);return;}
    if(isStillImage(name)){message("A still image can be saved or opened, but is not a supported Media Tools source.",true);return;}
    if(inputs.length&&!(inputs.length===1&&inputs[0].ref===ref)&&!confirm("Use this result as the only input for a new operation? Your current input selection will be replaced; no files will be deleted."))return;
    const prior=JSON.stringify(inputs);
    reuseBusy=true;controls();
    try{
      const {info}=await post("/api/media/inspect",{ref});
      if(JSON.stringify(inputs)!==prior){message("Input selection changed during inspection. Click Use result as input again.",true);return;}
      const hasVideo=info.streams.some(s=>s.type==="video"&&!s.attachedPicture),hasAudio=info.streams.some(s=>s.type==="audio");
      if(!hasVideo&&!hasAudio)throw Error("The selected result has no supported video or audio stream.");
      inputs=[{ref,name:basename(name)}];orderMissing=[];
      const op=hasVideo?"video":"audio";
      m("mediaOperation").value=op;operationUI();
      const extension=basename(name).split(".").pop().toLowerCase();
      if(spec[op].formats.includes(extension))m("mediaFormat").value=extension;
      m("mediaQuality").value="balanced";
      m("mediaStart").value="0";m("mediaEnd").value="";
      m("mediaName").value=freshName(name);
      renderInputs();
      message("Result loaded as the only input. "+(hasVideo?"Convert / compress video":"Convert / extract audio")+" selected. Choose another operation if needed, then run it. Your original file will not be changed.");
    }catch(e){error(e);}finally{reuseBusy=false;controls();await refresh();}
  }
  function resultInputButton(ref,name,cls="btn"){
    const button=btn("Use result as input",()=>useResult(ref,name),cls);
    if(isStillImage(name)){button.disabled=true;button.title="Still images are not supported as Media Tools inputs.";}
    else button.title="Start a new processing operation using this result as the only input.";
    return button;
  }
  function renderInputs(){
    const list=m("mediaSelected");list.replaceChildren();m("mediaInfo").classList.add("hidden");m("mediaInfo").textContent="";
    if(!inputs.length)list.append(el("div","empty","Add media files above."));
    inputs.forEach((f,i)=>{
      const row=el("div","media-file-row"),name=el("div","media-file-name",(i+1)+". "+f.name);name.title=f.ref;
      const tools=el("div","row"),up=btn("↑",()=>{[inputs[i-1],inputs[i]]=[inputs[i],inputs[i-1]];renderInputs();}),down=btn("↓",()=>{[inputs[i],inputs[i+1]]=[inputs[i+1],inputs[i]];renderInputs();});up.disabled=i===0;down.disabled=i===inputs.length-1;up.title="Move up";down.title="Move down";tools.append(up,down,btn("Remove",()=>{inputs.splice(i,1);renderInputs();}));row.append(name,tools);list.append(row);
    });
    controls();
  }
  async function listFiles(dir){
    if(listingBusy)return;listingBusy=true;const list=m("mediaFiles");list.replaceChildren(el("div","empty","Reading files…"));
    try{
      const data=await post("/api/media/list",{dir,recursive:m("mediaRecursive").checked});
      if(!data.network){m("mediaDir").value=data.dir;parent=data.parent;m("mediaUp").disabled=!parent;}
      else parent=null;
      list.replaceChildren();if(!data.entries.length)list.append(el("div","empty","No supported media files found."));
      for(const f of data.entries){
        const row=el("div","media-file-row"),name=el("div","media-file-name",(f.directory?"▸ ":"")+f.name);name.title=f.ref;
        const sub=el("small","",f.directory?"Folder":[fileSize(f.size),f.group].filter(Boolean).join(" · "));if(sub.textContent)name.append(sub);
        row.append(name,btn(f.directory?"Open":"Add",()=>f.directory?listFiles(f.ref):add(f.ref,f.name)));list.append(row);
      }
      if(data.truncated)list.append(el("div","empty","Listing limit reached. Open a subfolder or narrow the source folder."));
    }catch(e){list.replaceChildren(el("div","empty",e.message));}finally{listingBusy=false;}
  }
  function operationUI(){
    const op=m("mediaOperation").value,c=spec[op],format=m("mediaFormat");format.replaceChildren();
    if(c)for(const f of c.formats){const o=el("option","",f.toUpperCase());o.value=f;format.append(o);}
    format.disabled=!c||op==="track";m("mediaOperationHint").textContent=c?.hint||"Choose a specific operation. No files are processed automatically.";
    const encode=["merge","trim"].includes(op);
    m("mediaJoinModeGroup").classList.toggle("hidden",op!=="join");m("mediaJoinMode").value="auto";
    m("mediaEncodeGroup").classList.toggle("hidden",!encode);m("mediaEncodeLabel").textContent=op==="join"?"Normalize and re-encode (H.264 + AAC)":op==="trim"?"Re-encode for accurate trim":"Re-encode instead of copying";
    m("mediaShortestGroup").classList.toggle("hidden",op!=="merge");m("mediaTimeGroup").classList.toggle("hidden",!["trim","frame"].includes(op));m("mediaEndGroup").classList.toggle("hidden",op!=="trim");
    m("mediaEncode").checked=false;m("mediaShortest").checked=false;m("mediaResolution").value="0";
    changeEncode();controls();
  }
  function changeEncode(){
    const op=m("mediaOperation").value,re=op==="join"?m("mediaJoinMode").value!=="copy":m("mediaEncode").checked;
    m("mediaQualityGroup").classList.toggle("hidden",!["video","audio","normalize"].includes(op)&&!(["join","merge","trim"].includes(op)&&re));
    m("mediaResolutionGroup").classList.toggle("hidden",op!=="video"&&!(["join","trim"].includes(op)&&re));
    
    for(const option of m("mediaFormat").options)option.disabled=re&&(op==="join"&&["webm","avi"].includes(option.value)||op==="merge"&&option.value==="ts");
    if(m("mediaFormat").selectedOptions[0]?.disabled)m("mediaFormat").value="mp4";
  }
  function controls(){
    const op=m("mediaOperation").value,c=spec[op],busy=mediaState?.busy||submitBusy||orderBusy||reuseBusy,ready=mediaState?.ready&&!mediaState?.storageError;
    const run=m("mediaRun");run.textContent=actionNames[op]||"Run FFmpeg";
    let reason="";
    if(!mediaState)reason="Checking FFmpeg readiness.";
    else if(!ready)reason="FFmpeg or FFprobe is unavailable, or media history cannot be saved.";
    else if(busy)reason="Wait for the current processing or inspection to finish.";
    else if(!c)reason="Choose an operation.";
    else if(inputs.length<c.min)reason=op==="join"&&inputs.length===1?"Only one input selected. Add another video to merge, or choose a single-file operation.":"Select "+(c.min===1?"one input file":"at least "+c.min+" input files")+". "+inputs.length+" selected.";
    else if(inputs.length>c.max)reason="This operation accepts "+(c.max===1?"one input file":c.max+" input files")+"; remove extra inputs.";
    run.disabled=!!reason;run.title=reason||"Create a new output file; the input files stay unchanged.";
    m("mediaOperationHint").textContent=[c?.hint||"No files are processed automatically.",reason].filter(Boolean).join(" ");
    m("mediaPreview").disabled=inputs.length!==1;m("mediaBatch").disabled=!ready||busy||!c||c.max!==1||inputs.length<2||inputs.length>100;m("mediaInspect").disabled=!ready||busy||inputs.length!==1;m("mediaStop").textContent=mediaState?.batch?"Stop batch":"Stop processing";m("mediaStop").disabled=!mediaState?.jobs.some(j=>["running","preparing"].includes(j.status));
    m("mediaHealth").textContent=!mediaState?"Checking tools…":mediaState.storageError||(!mediaState.ready?"FFmpeg and FFprobe are both required. Install them and refresh Diagnostics.":"FFmpeg + FFprobe ready · Original files remain unchanged");
  }
  function activeJob(){return mediaState?.jobs.find(j=>["running","preparing","stopping"].includes(j.status));}
  function renderJobs(){
    if(!mediaState)return;const jobs=mediaState.jobs,active=activeJob();m("mediaJobState").textContent=active?active.label+" · "+active.status+(mediaState.batch?" · "+mediaState.batch.waiting+" waiting":""):"Idle";
    if(!selectedJob&&jobs.length)selectedJob=jobs.at(-1).id;
    const fingerprint=JSON.stringify([jobs,selectedJob]);if(fingerprint===jobFingerprint)return;jobFingerprint=fingerprint;
    const list=m("mediaJobs"),scroll=list.scrollTop;list.replaceChildren();if(!jobs.length)list.append(el("div","empty","No processing jobs yet."));
    for(const j of jobs.slice().reverse()){
      const row=el("div","media-job"+(selectedJob===j.id?" selected":""));row.tabIndex=0;row.setAttribute("role","button");row.onclick=()=>select(j.id);row.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();select(j.id);}};
      const top=el("div","section-head"),name=el("div","job-name",j.label);name.title=j.output;top.append(name,el("span","tag "+j.status,j.status+" · "+Math.round(j.progress||0)+"%"));
      const details=el("div","job-meta",j.error||basename(j.output)+(j.joinMethod?" · "+j.joinMethod:"")+(j.speed?" · "+j.speed:""));details.title=details.textContent;const bar=el("div","progress"),fill=el("div");fill.style.width=Math.max(0,Math.min(100,j.progress||0))+"%";bar.append(fill);row.append(top,details,bar);list.append(row);
    }list.scrollTop=scroll;
  }
  function select(id){selectedJob=id;jobFingerprint="";resultKey="";logCache=null;renderJobs();refreshSelected();}
  async function refreshSelected(){
    const j=mediaState?.jobs.find(x=>x.id===selectedJob);
    if(!j){m("mediaResultPath").textContent="";return;}
    const key=j.id+":"+j.status;
    if(key!==resultKey){
      resultKey=key;const row=m("mediaResultActions");row.replaceChildren();m("mediaResultPath").textContent=j.status==="completed"?"Completed file: "+j.output:"";m("mediaResultPath").title=m("mediaResultPath").textContent;
      if(j.status==="completed"){
        if(mediaState.network){
          try{const r=await get("/api/media/job/"+j.id+"/files");if(resultKey!==key)return;for(const f of r.files){const a=el("a","btn small primary","Save "+f.name);a.href="/api/media/job/"+j.id+"/files/"+f.id;a.download=f.name;a.title=f.name;row.append(a,resultInputButton("m:"+j.id+":"+f.id,f.name,"btn"));if(!isStillImage(f.name))row.append(btn("Preview result",()=>previewRef("m:"+j.id+":"+f.id,f.name)));}}catch(e){row.append(el("span","hint",e.message));}
        }else row.append(btn("Open output folder",async()=>{try{const r=await post("/api/media/open",{id:j.id});if(r.nativePath&&window.ytdforgeDesktop)await window.ytdforgeDesktop.openFolder(r.nativePath);}catch(e){error(e);}},"btn primary"),resultInputButton(j.output,basename(j.output),"btn"));if(!mediaState.network&&!isStillImage(j.output))row.append(btn("Preview result",()=>previewRef(j.output,basename(j.output))));
      }
    }
    const id=j.id;try{const r=await get("/api/media/job/"+id+"/log");if(selectedJob!==id)return;if(logCache!==r.log){const box=m("mediaLog"),atBottom=box.scrollHeight-box.scrollTop-box.clientHeight<30;const first=logCache===null;logCache=r.log;box.textContent=r.log||"Preparing media…";if(first||atBottom)box.scrollTop=box.scrollHeight;}}catch(e){m("mediaLog").textContent=e.message;}
  }
  async function refresh(){
    if(polling||!m("mediaDialog").open)return;polling=true;
    try{mediaState=await get("/api/media/state");controls();renderJobs();await refreshSelected();}catch(e){m("mediaHealth").textContent=e.message;}finally{polling=false;}
  }
  async function openMedia(quickMerge=false){
    if(quickMerge&&inputs.length&&!confirm("Start a new video merge? The previous input selection will be cleared; files will not be deleted."))return;
    m("mediaDialog").showModal();const remote=!!state?.network,desktop=!!state?.desktop;
    m("mediaLocalBrowse").classList.toggle("hidden",remote);m("mediaRemoteHint").classList.toggle("hidden",!remote);m("mediaOutputGroup").classList.toggle("hidden",remote);
    m("mediaNative").classList.toggle("hidden",!desktop);m("mediaPickOutput").classList.toggle("hidden",!desktop);
    m("mediaOutputHint").textContent=remote?"Processed files are stored on the server and can be saved to this computer.":"A new file is created; original media is never overwritten.";
    if(quickMerge){
      inputs=[];orderMissing=[];renderInputs();m("mediaRecursive").checked=true;m("mediaOperation").value="join";operationUI();
      // The dedicated merge action chooses an interoperable MP4; mixed
      // formats and portrait/landscape clips are normalized if necessary.
      m("mediaFormat").value="mp4";m("mediaJoinMode").value="auto";changeEncode();m("mediaResolution").value="0";
      m("mediaName").value="Merged-"+new Date().toISOString().replace(/[:.]/g,"-");
      if(!remote){const folder=m("outDir").value.trim()||"downloads";m("mediaDir").value=folder;m("mediaOutput").value=folder;}
      message("Loading your completed downloads in submission order…");
      controls();
    }
    await refresh();if(quickMerge)await loadOrder();await listFiles(m("mediaDir").value||undefined);
  }
  async function loadOrder(){
    if(orderBusy)return;orderBusy=true;controls();
    try{
      const r=await post("/api/media/download-order",{dir:m("mediaDir").value.trim()||m("outDir").value.trim()||"downloads"});
      if(r.pending)throw Error(r.pending+" download(s) are still waiting or running. Wait for them to finish, then load download order.");
      orderMissing=r.missing;
      if(r.entries.length>500)throw Error("This folder has more than 500 completed videos. Merge smaller groups.");
      inputs=r.entries.map(f=>({ref:f.ref,name:f.name}));renderInputs();
      const omitted=r.unsuccessful?" "+r.unsuccessful+" unsuccessful job(s) excluded.":"",duplicates=r.duplicate?" "+r.duplicate+" duplicate file(s) excluded.":"";
      const missing=orderMissing.length?" "+orderMissing.length+" download(s) could not be matched automatically (first: "+orderMissing[0].title+"). Review or add files manually.":"";
      message((inputs.length>=2?inputs.length+" videos loaded in download-list order. Click Merge video files to join them."+omitted+duplicates:"Fewer than two matched videos. Retain the download history or select files manually."+omitted)+missing,inputs.length<2||!!orderMissing.length);
    }catch(e){inputs=[];orderMissing=[];renderInputs();error(e);}finally{orderBusy=false;controls();}
  }
  m("mediaLoadOrder").onclick=()=>loadOrder();
  m("mediaTools").onclick=()=>openMedia(false);
  m("mergeFiles").onclick=()=>openMedia(true);
  m("mediaClose").onclick=()=>m("mediaDialog").close();m("mediaRefresh").onclick=()=>listFiles(m("mediaDir").value||undefined);
  m("mediaRecursive").onchange=()=>listFiles(m("mediaDir").value||undefined);
  m("mediaGo").onclick=()=>listFiles(m("mediaDir").value||undefined);m("mediaUp").onclick=()=>parent&&listFiles(parent);
  m("mediaDir").onkeydown=e=>{if(e.key==="Enter")listFiles(m("mediaDir").value);};
  m("mediaAddPath").onclick=()=>{const f=m("mediaDirect").value.trim();if(f){add(f);m("mediaDirect").value="";}};
  m("mediaNative").onclick=async()=>{try{const paths=await window.ytdforgeDesktop.chooseFiles();for(const f of paths||[])add(f);}catch(e){error(e);}};
  m("mediaPickOutput").onclick=async()=>{try{const d=await window.ytdforgeDesktop.chooseFolder();if(d)m("mediaOutput").value=d;}catch(e){error(e);}};
  m("mediaClear").onclick=()=>{inputs=[];orderMissing=[];renderInputs();};
  m("mediaOperation").onchange=operationUI;m("mediaJoinMode").onchange=()=>{changeEncode();controls();};m("mediaEncode").onchange=()=>{changeEncode();controls();};
  m("mediaInspect").onclick=async()=>{try{m("mediaInfo").classList.remove("hidden");m("mediaInfo").textContent="Inspecting…";const r=await post("/api/media/inspect",{ref:inputs[0].ref}),p=r.info;const lines=[p.name,"Container: "+p.container,"Duration: "+p.duration.toFixed(2)+" s · "+fileSize(p.size),"Bitrate: "+Math.round(p.bitrate/1000)+" kb/s"];for(const s of p.streams)lines.push(s.type+": "+s.codec+(s.width?" · "+s.width+"×"+s.height+" · "+s.fps+" fps":"")+(s.channels?" · "+s.channels+" channels · "+s.sampleRate+" Hz":"")+(s.language?" · "+s.language:""));m("mediaInfo").textContent=lines.join("\n");}catch(e){m("mediaInfo").textContent=e.message;}};
  function previewRef(ref,name){
    openPlayer(ref,(start,end)=>{inputs=[{ref,name}];orderMissing=[];m("mediaOperation").value="trim";operationUI();m("mediaEncode").checked=true;changeEncode();m("mediaStart").value=start.toFixed(3);m("mediaEnd").value=end.toFixed(3);m("mediaName").value=freshName(name);renderInputs();message("Trim range loaded. Click Trim video to create a new clip.");});
  }
  m("mediaPreview").onclick=()=>{if(inputs.length===1)previewRef(inputs[0].ref,inputs[0].name);};
  const processingFields=["mediaOperation","mediaFormat","mediaQuality","mediaResolution","mediaJoinMode","mediaEncode","mediaShortest"];
  m("processingProfiles").onclick=()=>openProfiles({title:"Processing presets",key:"ytdforge-processing-profiles",builtins:[
    {name:"High quality MP4",data:{mediaOperation:"video",mediaFormat:"mp4",mediaQuality:"high",mediaResolution:"0"}},
    {name:"Compact 720p MP4",data:{mediaOperation:"video",mediaFormat:"mp4",mediaQuality:"small",mediaResolution:"720"}},
    {name:"MP3 extraction",data:{mediaOperation:"audio",mediaFormat:"mp3",mediaQuality:"balanced"}},
    {name:"Normalize WAV",data:{mediaOperation:"normalize",mediaFormat:"wav",mediaQuality:"balanced"}},
    {name:"Fast lossless join",data:{mediaOperation:"join",mediaFormat:"mp4",mediaJoinMode:"copy"}}
  ],capture:()=>Object.fromEntries(processingFields.map(k=>[k,["mediaEncode","mediaShortest"].includes(k)?m(k).checked:m(k).value])),apply:data=>{if(!spec[data.mediaOperation])return;m("mediaOperation").value=data.mediaOperation;operationUI();for(const k of processingFields.slice(1))if(k in data){if(["mediaEncode","mediaShortest"].includes(k))m(k).checked=!!data[k];else m(k).value=data[k];}changeEncode();controls();message("Processing preset applied. Select inputs and run when ready.");},hint:"Presets save processing options, not source paths, output names or trim timestamps."});
  function mediaRequest(){return {operation:m("mediaOperation").value,inputs:inputs.map(f=>f.ref),format:m("mediaFormat").value,quality:m("mediaQuality").value,resolution:Number(m("mediaResolution").value),encode:m("mediaEncode").checked,joinMode:m("mediaJoinMode").value,shortest:m("mediaShortest").checked,start:m("mediaStart").value,end:m("mediaEnd").value,outputName:m("mediaName").value,outputDir:m("mediaOutput").value};}
  m("mediaBatch").onclick=async()=>{if(m("mediaBatch").disabled||!confirm("Process "+inputs.length+" inputs individually using these options? A separate output will be created for each file."))return;submitBusy=true;controls();try{const r=await post("/api/media/batch",mediaRequest());selectedJob=r.id;logCache=null;jobFingerprint="";resultKey="";message(r.total+" files queued for separate processing.");await refresh();}catch(e){error(e);}finally{submitBusy=false;controls();}};
  m("mediaRun").onclick=async()=>{const op=m("mediaOperation").value;if(!spec[op]||m("mediaRun").disabled)return;if(op==="join"&&orderMissing.length&&!confirm(orderMissing.length+" download(s) were not matched automatically. Merge the currently selected files only?"))return;submitBusy=true;controls();try{
      const r=await post("/api/media/start",{operation:op,inputs:inputs.map(f=>f.ref),format:m("mediaFormat").value,quality:m("mediaQuality").value,resolution:Number(m("mediaResolution").value),encode:m("mediaEncode").checked,joinMode:m("mediaJoinMode").value,shortest:m("mediaShortest").checked,start:m("mediaStart").value,end:m("mediaEnd").value,outputName:m("mediaName").value,outputDir:m("mediaOutput").value});
      selectedJob=r.id;logCache=null;jobFingerprint="";resultKey="";message(op==="join"?"Merging selected video files…":"Media operation started.");await refresh();
    }catch(e){error(e);}finally{submitBusy=false;controls();}
  };
  m("mediaStop").onclick=async()=>{try{const j=activeJob();if(j){await post("/api/media/cancel",{id:j.id});await refresh();}}catch(e){error(e);}};
  operationUI();renderInputs();setInterval(refresh,1100);
})();
