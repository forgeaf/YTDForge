"use strict";
const {contextBridge,ipcRenderer}=require("electron");
contextBridge.exposeInMainWorld("ytdforgeDesktop",{
  chooseFiles:()=>ipcRenderer.invoke("ytdforge:choose-files"),
  chooseFolder:()=>ipcRenderer.invoke("ytdforge:choose-folder"),
  openFolder:folder=>ipcRenderer.invoke("ytdforge:open-folder",folder),
  getPreference:key=>ipcRenderer.sendSync("ytdforge:preference-get",key),
  setPreference:(key,value)=>ipcRenderer.sendSync("ytdforge:preference-set",key,value),
  close:()=>ipcRenderer.invoke("ytdforge:close")
});
