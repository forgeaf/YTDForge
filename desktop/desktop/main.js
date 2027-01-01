"use strict";
const {app,BrowserWindow,dialog,ipcMain,shell,Menu}=require("electron");
const fs=require("node:fs"),path=require("node:path"),net=require("node:net"),http=require("node:http"),crypto=require("node:crypto");
const {spawn}=require("node:child_process");
const ROOT=path.join(__dirname,"..");
const {editMenuTemplate}=require("./edit-menu");
const {portableRoot,prepareStorage,relativeFolder,preferenceStore}=require("./storage");
app.setName("YTDForge Desktop");
let storage,location;
try{
  location=portableRoot({appRoot:ROOT,packaged:app.isPackaged,platform:process.platform,env:process.env,installedRoot:app.isPackaged?app.getPath("userData"):ROOT});
  storage=prepareStorage(location.root);
  // Override Electron's persistent profile and browser cache before ready,
  // so a portable launch never silently falls back to AppData.
  app.setPath("userData",storage.profile);
  app.setPath("sessionData",storage.session);
  app.setPath("crashDumps",storage.crash);
  app.setAppLogsPath(storage.logs);
}catch(e){
  dialog.showErrorBox("Cannot prepare YTDForge storage","YTDForge needs a writable application folder. Move the portable application to a writable directory and try again.\n\n"+e.message);
  app.exit(1);return;
}
const DATA=storage.root,LOGS=storage.logs,DOWNLOADS=storage.downloads;
const logFile=path.join(LOGS,"desktop.log");
let win,backend,bootstrap,origin,instance,closing=false,ready=false;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function log(line){try{fs.appendFileSync(logFile,"["+new Date().toISOString()+"] "+line+"\n");}catch{}}
const preferences=preferenceStore(path.join(storage.data,"desktop-preferences.json"),log);
function freePort(){return new Promise((resolve,reject)=>{const s=net.createServer();s.once("error",reject);s.listen(0,"127.0.0.1",()=>{const p=s.address().port;s.close(()=>resolve(p));});});}
function child(file,extra={}){
  const env={...process.env,ELECTRON_RUN_AS_NODE:"1",YTDFORGE_DATA_ROOT:DATA,YTDFORGE_NETWORK:"0",YTDFORGE_DESKTOP:"1",YTDFORGE_PORTABLE:location.portable?"1":"0",DENO_DIR:path.join(storage.cache,"deno"),...extra};delete env.YTDFORGE_NET_PASSWORD;
  const p=spawn(process.execPath,[path.join(ROOT,file)],{cwd:DATA,env,windowsHide:true,stdio:["ignore","pipe","pipe"]});
  p.stdout.on("data",b=>log(b.toString().trimEnd()));p.stderr.on("data",b=>log(b.toString().trimEnd()));
  p.on("error",e=>log("Child error: "+e.message));return p;
}
async function request(route,body,token){
  const url=origin+route;
  return new Promise((resolve,reject)=>{
    const payload=body===undefined?null:JSON.stringify(body);
    const req=http.request(url,{method:payload?"POST":"GET",headers:payload?{"Content-Type":"application/json","Content-Length":Buffer.byteLength(payload),"X-YTDForge-Token":token}:{}},res=>{let text="";res.on("data",b=>text+=b);res.on("end",()=>{try{const j=JSON.parse(text);j.ok?resolve(j):reject(Error(j.error||"Backend request failed."));}catch(e){reject(e);}});});
    req.setTimeout(3000,()=>req.destroy(Error("Backend request timed out.")));req.on("error",reject);req.end(payload||undefined);
  });
}
function verifyIPC(event){
  if(!win||event.sender!==win.webContents||!event.senderFrame||new URL(event.senderFrame.url).origin!==origin||!ready)throw Error("Invalid desktop request.");
}
function createWindow(){
  win=new BrowserWindow({width:1420,height:940,minWidth:950,minHeight:650,show:false,title:"YTDForge Desktop",icon:path.join(__dirname,"icon.png"),autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,"preload.js"),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true}});
  win.setMenuBarVisibility(false);
  win.webContents.setWindowOpenHandler(()=>({action:"deny"}));
  // Native Electron context menu for all text inputs, textareas and
  // selected read-only text (for instance the processing/download logs).
  win.webContents.on("context-menu",(_event,params)=>{
    if(!ready||!win||win.isDestroyed())return;
    try{if(new URL(params.pageURL).origin!==origin)return;}catch{return;}
    const template=editMenuTemplate(params);
    if(template.length)Menu.buildFromTemplate(template).popup({window:win});
  });
  win.webContents.on("will-navigate",(e,url)=>{if(!origin||new URL(url).origin!==origin)e.preventDefault();});
  win.webContents.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
  win.webContents.on("will-attach-webview",e=>e.preventDefault());
  win.on("close",e=>{if(!closing){e.preventDefault();tryQuit();}});
  win.once("ready-to-show",()=>win.show());
  win.loadFile(path.join(__dirname,"startup.html"));
}
async function tryQuit(){
  if(closing)return;
  if(!ready){dialog.showMessageBox(win,{type:"info",title:"YTDForge",message:"Initial startup is still running. Please wait for setup to finish."});return;}
  try{
    const s=await request("/api/state");
    if(s.instance!==instance)throw Error("Backend identity mismatch.");
    if(s.updating||s.mediaBusy||s.jobs.some(j=>["running","stopping"].includes(j.status))){
      await dialog.showMessageBox(win,{type:"info",title:"Downloads running",message:"Stop active downloads and Media Tools jobs before closing.",detail:"Waiting jobs are saved and can be resumed next time."});return;
    }
    await request("/api/shutdown",{},s.token);closing=true;app.quit();
  }catch(e){await dialog.showMessageBox(win,{type:"error",message:"Could not close the backend cleanly.",detail:e.message+"\nSee "+logFile});}
}
// Only allowlisted JSON preferences are exposed, never arbitrary files.
ipcMain.on("ytdforge:preference-get",(event,key)=>{try{verifyIPC(event);event.returnValue=preferences.get(key);}catch{event.returnValue=null;}});
ipcMain.on("ytdforge:preference-set",(event,key,value)=>{try{verifyIPC(event);event.returnValue=preferences.set(key,value);}catch{event.returnValue=false;}});
ipcMain.handle("ytdforge:choose-folder",async e=>{verifyIPC(e);const r=await dialog.showOpenDialog(win,{title:"Choose download folder",defaultPath:DOWNLOADS,properties:["openDirectory","createDirectory"]});return r.canceled?null:relativeFolder(DATA,r.filePaths[0]);});
ipcMain.handle("ytdforge:choose-files",async e=>{verifyIPC(e);const r=await dialog.showOpenDialog(win,{title:"Choose media files",defaultPath:DOWNLOADS,properties:["openFile","multiSelections"],filters:[{name:"Media files",extensions:["mp4","mkv","webm","mov","avi","m4v","ts","m2ts","flv","3gp","mpg","mpeg","mp3","m4a","wav","flac","ogg","opus","aac","mka","wma","aiff","alac","ac3","oga","weba","mp2"]}]});return r.canceled?[]:r.filePaths;});
ipcMain.handle("ytdforge:open-folder",async(e,value)=>{verifyIPC(e);if(typeof value!=="string"||!path.isAbsolute(value)||!fs.existsSync(value)||!fs.statSync(value).isDirectory())throw Error("Invalid native folder.");const error=await shell.openPath(value);if(error)throw Error(error);return true;});
ipcMain.handle("ytdforge:close",async e=>{verifyIPC(e);await tryQuit();return true;});
async function start(){
  createWindow();
  log("Starting YTDForge Desktop "+app.getVersion()+" | "+(location.portable?"Portable":"Installed")+" storage: "+DATA);
  if(process.env.YTDFORGE_SKIP_BOOTSTRAP!=="1"){
    bootstrap=child("bootstrap-tools.js");
    const result=await new Promise(resolve=>{bootstrap.once("close",resolve);bootstrap.once("error",()=>resolve(1));});
    bootstrap=null;if(result!==0){log("Tool preparation failed; use Diagnostics to retry.");}
  }
  const port=await freePort();origin="http://127.0.0.1:"+port;instance=crypto.randomBytes(24).toString("hex");
  backend=child("server.js",{PORT:String(port),YTDFORGE_INSTANCE:instance});
  backend.once("close",code=>{log("Backend exited "+code);if(!closing&&ready){ready=false;closing=true;dialog.showErrorBox("YTDForge backend stopped","See "+logFile);app.quit();}});
  for(let i=0;i<120;i++){
    if(backend.exitCode!==null)break;
    try{const state=await request("/api/state");if(state.instance===instance){ready=true;await win.loadURL(origin);return;}}catch{}
    await wait(500);
  }
  if(backend.exitCode===null)backend.kill();
  throw Error("The local backend did not become ready. See "+logFile);
}
if(!app.requestSingleInstanceLock()){app.quit();}
else{
  app.on("second-instance",()=>{if(win){if(win.isMinimized())win.restore();win.focus();}});
  app.whenReady().then(start).catch(e=>{log(e.message);closing=true;dialog.showErrorBox("YTDForge startup failed",e.message);app.quit();});
  app.on("before-quit",e=>{if(!closing&&win){e.preventDefault();tryQuit();}});
  app.on("window-all-closed",()=>{if(closing)app.quit();});
}
