"use strict";
const fs=require("node:fs"), path=require("node:path");
const KEYS=new Set(["ytdforge-settings","ytdforge-theme","ytdforge-drafts","ytdforge-download-profiles","ytdforge-processing-profiles","ytdforge-skip-duplicates"]);
const MAX_BYTES=8*1024*1024;
function portableRoot({appRoot,packaged,platform,env,installedRoot}){
  const paths=platform==="win32"?path.win32:path.posix;
  if(!packaged)return {root:paths.resolve(appRoot),portable:true};
  // Packaged launchers expose the actual outer file location, rather than
  // the temporary extraction directory or read-only AppImage mount.
  if(platform==="win32"&&env.PORTABLE_EXECUTABLE_DIR){
    if(!paths.isAbsolute(env.PORTABLE_EXECUTABLE_DIR))throw Error("Invalid portable executable directory.");
    return {root:paths.resolve(env.PORTABLE_EXECUTABLE_DIR),portable:true};
  }
  if(platform==="linux"&&env.APPIMAGE){
    if(!paths.isAbsolute(env.APPIMAGE))throw Error("Invalid AppImage path.");
    return {root:paths.dirname(env.APPIMAGE),portable:true};
  }
  return {root:paths.resolve(installedRoot),portable:false};
}
function prepareStorage(root){
  fs.mkdirSync(root,{recursive:true});
  const probe=fs.mkdtempSync(path.join(root,".write-check-"));
  fs.rmdirSync(probe);
  const dirs={root,profile:path.join(root,"electron-profile"),logs:path.join(root,"logs"),downloads:path.join(root,"downloads"),mediaOutput:path.join(root,"media-output"),data:path.join(root,"data"),cache:path.join(root,"cache"),tools:path.join(root,"tools")};
  dirs.session=path.join(dirs.profile,"session");
  dirs.crash=path.join(dirs.profile,"crash-dumps");
  for(const dir of Object.values(dirs))fs.mkdirSync(dir,{recursive:true});
  return dirs;
}
function relativeFolder(root,folder){
  const rel=path.relative(root,folder);
  return rel&&!path.isAbsolute(rel)&&rel!==".."&&!rel.startsWith(".."+path.sep)?rel:folder;
}
function preferenceStore(file,log=()=>{}){
  let values={},readOnly=false;
  try{
    const raw=JSON.parse(fs.readFileSync(file,"utf8"));
    if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("Invalid preferences file.");
    for(const key of KEYS)if(typeof raw[key]==="string")values[key]=raw[key];
  }catch(e){if(e.code!=="ENOENT"){readOnly=true;log("Desktop preferences could not be loaded; original file preserved: "+e.message);}}
  return {
    get(key){return KEYS.has(key)&&Object.hasOwn(values,key)?values[key]:null;},
    set(key,value){
      if(readOnly||!KEYS.has(key)||typeof value!=="string"||Buffer.byteLength(value)>MAX_BYTES)return false;
      try{JSON.parse(value);}catch{return false;}
      if(values[key]===value)return true;
      const next={...values,[key]:value},serialized=JSON.stringify(next,null,2);
      if(Buffer.byteLength(serialized)>MAX_BYTES)return false;
      const tmp=file+".tmp";
      try{fs.writeFileSync(tmp,serialized,{mode:0o600});fs.renameSync(tmp,file);values=next;return true;}
      catch(e){log("Desktop preferences could not be saved: "+e.message);return false;}
    }
  };
}
module.exports={portableRoot,prepareStorage,relativeFolder,preferenceStore};
