// UNBEATEN – Windows (Electron) shell
// Serves the bundled web app from a private app:// protocol (so Web Workers + WASM work offline)
// and keeps itself updated from GitHub Releases through electron-updater.
const { app, BrowserWindow, protocol, ipcMain, Menu, session } = require("electron");
const path = require("path");
const fs = require("fs");

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

const ROOT = path.join(__dirname, "app");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".txt": "text/plain; charset=utf-8",
};

let win = null;
let autoUpdater = null;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on("second-instance", () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

function send(payload) {
  if (win && !win.isDestroyed()) win.webContents.send("update", payload);
}

function setupUpdater() {
  if (!app.isPackaged) return;
  try {
    ({ autoUpdater } = require("electron-updater"));
  } catch (e) {
    console.error("electron-updater missing", e);
    return;
  }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("checking-for-update", () => send({ state: "checking" }));
  autoUpdater.on("update-available", (i) => send({ state: "available", version: i.version, percent: 0 }));
  autoUpdater.on("update-not-available", () => send({ state: "uptodate" }));
  autoUpdater.on("download-progress", (p) => send({ state: "downloading", percent: p.percent }));
  autoUpdater.on("update-downloaded", (i) => send({ state: "ready", version: i.version }));
  autoUpdater.on("error", () => send({ state: "error" }));

  ipcMain.on("check-update", () => autoUpdater.checkForUpdates().catch(() => send({ state: "error" })));
  ipcMain.on("install-update", () => autoUpdater.quitAndInstall(true, true));
}

function createWindow() {
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 420,
    minHeight: 640,
    backgroundColor: "#070a10",
    title: "UNBEATEN",
    icon: path.join(ROOT, "icons", "icon-512.png"),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: !app.isPackaged,
      spellcheck: false,
    },
  });
  // The window may never open other windows or navigate away from the bundled app.
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith("app://unbeaten/")) e.preventDefault();
  });
  win.loadURL("app://unbeaten/index.html");
  win.on("closed", () => (win = null));
}

app.whenReady().then(() => {
  // no camera / mic / geolocation / notifications … – this is a chess game
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  protocol.handle("app", async (request) => {
    const url = new URL(request.url);
    let rel = decodeURIComponent(url.pathname);
    if (rel === "/" || rel === "") rel = "/index.html";
    const file = path.normalize(path.join(ROOT, rel));
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return new Response("Forbidden", { status: 403 });
    try {
      const data = await fs.promises.readFile(file);
      return new Response(data, { headers: { "content-type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream" } });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });

  ipcMain.handle("app-version", () => app.getVersion());
  setupUpdater();
  createWindow();
});

app.on("window-all-closed", () => app.quit());
