const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktop", {
  platform: process.platform,
  appVersion: () => ipcRenderer.invoke("app-version"),
  onUpdate: (cb) => ipcRenderer.on("update", (_e, data) => cb(data)),
  installUpdate: () => ipcRenderer.send("install-update"),
  checkUpdate: () => ipcRenderer.send("check-update"),
});
