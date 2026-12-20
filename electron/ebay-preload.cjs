// Preload for the eBay windows: lets the "Save login" bar talk to the app.
const { contextBridge, ipcRenderer } = require("electron");

if (location.origin === "https://signin.ebay.com") contextBridge.exposeInMainWorld("hassBridge", {
  remember: (partial) => ipcRenderer.invoke("login-remember", partial),
  recall: () => ipcRenderer.invoke("login-recall"),
  forget: () => ipcRenderer.invoke("login-forget"),
  isKnown: (login) => ipcRenderer.invoke("login-known", login),
  save: (login) => ipcRenderer.invoke("login-save", login),
});
