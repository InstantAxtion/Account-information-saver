const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktop", {
  ebaySignIn: (account) => ipcRenderer.invoke("ebay-signin", account),
  uninstall: () => ipcRenderer.invoke("uninstall"),
  onSaveLogin: (cb) => {
    const h = (_e, login) => cb(login);
    ipcRenderer.on("save-login", h);
    return () => ipcRenderer.removeListener("save-login", h);
  },
  setKnownLogins: (hashes) => ipcRenderer.send("known-logins", hashes),
  setUiScale: (v) => ipcRenderer.invoke("ui-scale", v),
  onUiScale: (cb) => {
    const h = (_e, v) => cb(v);
    ipcRenderer.on("ui-scale-changed", h);
    return () => ipcRenderer.removeListener("ui-scale-changed", h);
  },
  updateCheck: (token) => ipcRenderer.invoke("update-check", token),
  updateInstall: (token) => ipcRenderer.invoke("update-install", token),
  onUpdateProgress: (cb) => {
    const h = (_e, percent) => cb(percent);
    ipcRenderer.on("update-progress", h);
    return () => ipcRenderer.removeListener("update-progress", h);
  },
});
