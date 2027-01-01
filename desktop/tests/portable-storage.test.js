"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {portableRoot,prepareStorage,relativeFolder,preferenceStore}=require("../desktop/storage");
test("source and packaged portable modes choose the application location, not AppData",()=>{
  const win={platform:"win32",appRoot:"D:\\Applications\\YTDForge",installedRoot:"C:\\Users\\John\\AppData\\Roaming\\YTDForge",env:{}};
  assert.deepEqual(portableRoot({...win,packaged:false}),{root:win.appRoot,portable:true});
  assert.deepEqual(portableRoot({...win,packaged:true,env:{PORTABLE_EXECUTABLE_DIR:"E:\\Portable Apps\\Forge"}}),{root:"E:\\Portable Apps\\Forge",portable:true});
  assert.deepEqual(portableRoot({...win,packaged:true}),{root:win.installedRoot,portable:false});
  const linux={platform:"linux",appRoot:"/tmp/mounted/app",installedRoot:"/home/test/.config/YTDForge",packaged:true,env:{APPIMAGE:"/home/test/Applications/Forge/YTDForge.AppImage"}};
  assert.deepEqual(portableRoot(linux),{root:"/home/test/Applications/Forge",portable:true});
  assert.throws(()=>portableRoot({...linux,env:{APPIMAGE:"relative.AppImage"}}),/Invalid AppImage/);
});
test("portable storage directories, preferences and paths remain inside the selected root",t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),"ytdforge-portable-"));t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const root=path.join(home,"Application with spaces"),legacy=path.join(home,"legacy-appdata"),external=path.join(home,"external");
  fs.mkdirSync(legacy);fs.writeFileSync(path.join(legacy,"old-download.mp4"),"preserve");
  const s=prepareStorage(root);
  for(const dir of Object.values(s)){assert.ok(dir===root||dir.startsWith(root+path.sep));assert.ok(fs.statSync(dir).isDirectory());}
  assert.equal(relativeFolder(root,s.downloads),"downloads");assert.equal(relativeFolder(root,external),external);
  const f=path.join(s.data,"desktop-preferences.json"),prefs=preferenceStore(f);
  assert.equal(prefs.get("ytdforge-theme"),null);
  assert.equal(prefs.set("ytdforge-theme",'"light"'),true);
  assert.equal(prefs.set("ytdforge-settings",'{"outDir":"downloads"}'),true);
  assert.equal(prefs.set("../../secret",'"bad"'),false);
  assert.equal(prefs.set("ytdforge-settings","invalid JSON"),false);
  const again=preferenceStore(f);
  assert.equal(again.get("ytdforge-theme"),'"light"');
  assert.equal(again.get("ytdforge-settings"),'{"outDir":"downloads"}');
  assert.equal(fs.readFileSync(path.join(legacy,"old-download.mp4"),"utf8"),"preserve");
  fs.writeFileSync(f,"broken storage");const bad=preferenceStore(f);
  assert.equal(bad.set("ytdforge-theme",'"dark"'),false);assert.equal(fs.readFileSync(f,"utf8"),"broken storage");
  assert.throws(()=>prepareStorage(f),/EEXIST|not a directory/i);
});
