// UNBEATEN – Windows (Electron) shell
// Serves the bundled web app from a private app:// protocol (so Web Workers + WASM work offline)
// and keeps itself updated from GitHub Releases through electron-updater.
const { app, BrowserWindow, protocol, ipcMain, Menu, session, Tray, nativeImage, net } = require("electron");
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
let tray = null;
let autoUpdater = null;
let CancellationToken = null;
let quitting = false;

const STALL_MS = 60_000; // no bytes for this long → cancel and retry
const BACKGROUND_GIVE_UP_MS = 10 * 60 * 1000; // hidden + no progress this long → quit

// ── update state (lives in the main process, so it survives closing the window) ──
const upd = {
  active: false, // a download loop is running
  ready: false, // downloaded, waiting to be installed
  background: false, // window closed while downloading → keep going invisibly
  info: null, // { version, total }
  progress: null, // last download-progress payload
  flag: null, // { state: "retrying" | "offline", ... }
  lastProgressAt: 0,
  cancel: null,
};

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on("second-instance", () => showWindow());
app.on("before-quit", () => (quitting = true));

function showWindow() {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  upd.background = false;
  destroyTray();
}

function send(payload) {
  if (win && !win.isDestroyed()) win.webContents.send("update", payload);
}

// ── tray: only exists while the game is closed but still updating ──
function trayImage() {
  try {
    return nativeImage.createFromPath(path.join(ROOT, "icons", "icon-192.png")).resize({ width: 16, height: 16 });
  } catch {
    return nativeImage.createEmpty();
  }
}
function updateTray() {
  if (!tray) return;
  const pct = upd.progress ? Math.round(upd.progress.percent || 0) : 0;
  tray.setToolTip(`UNBEATEN – جارٍ التحديث / Updating… ${pct}%`);
}
function showTray() {
  if (tray) return;
  tray = new Tray(trayImage());
  tray.on("click", showWindow);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "UNBEATEN", click: showWindow },
      { type: "separator" },
      { label: "إلغاء التحديث والخروج / Quit", click: () => ((quitting = true), app.quit()) },
    ]),
  );
  updateTray();
}
function destroyTray() {
  if (tray) tray.destroy();
  tray = null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitOnline() {
  while (!net.isOnline()) await sleep(3000);
}

/** Re-emits everything a freshly opened window needs to show the current download. */
function resync() {
  if (upd.ready) return send({ state: "ready", version: upd.info && upd.info.version });
  if (!upd.active || !upd.info) return false;
  send({ state: "available", version: upd.info.version, total: upd.info.total, percent: 0 });
  if (upd.progress) send({ state: "downloading", percent: upd.progress.percent, transferred: upd.progress.transferred, total: upd.progress.total, bytesPerSecond: upd.progress.bytesPerSecond });
  if (upd.flag) send(upd.flag);
  return true;
}

/**
 * Downloads the update and never gives up: it retries with back-off, waits for the connection
 * to return, and cancels + restarts a download that stops receiving bytes (stall watchdog).
 */
async function downloadLoop() {
  if (upd.active) return;
  upd.active = true;
  let attempt = 0;
  while (!upd.ready && !quitting) {
    if (!net.isOnline()) {
      upd.flag = { state: "offline" };
      send(upd.flag);
      await waitOnline();
    }
    const token = new CancellationToken();
    upd.cancel = () => token.cancel();
    upd.lastProgressAt = Date.now();
    try {
      await autoUpdater.downloadUpdate(token); // resolves after "update-downloaded"
      break;
    } catch {
      if (upd.ready || quitting) break;
      attempt++;
      upd.flag = { state: "retrying", attempt };
      send(upd.flag);
      await sleep(Math.min(30_000, 1500 * 2 ** (attempt - 1)));
    }
  }
  upd.cancel = null;
  upd.active = false;
}

function setupUpdater() {
  ipcMain.on("check-update", () => {
    if (!autoUpdater) return send({ state: "uptodate" }); // dev build: nothing to update
    if ((upd.active || upd.ready) && resync()) return;
    autoUpdater.checkForUpdates().catch(() => send({ state: "error" }));
  });
  ipcMain.on("install-update", () => autoUpdater && autoUpdater.quitAndInstall(true, true));

  if (!app.isPackaged) return;
  try {
    ({ autoUpdater, CancellationToken } = require("electron-updater"));
  } catch (e) {
    console.error("electron-updater missing", e);
    autoUpdater = null;
    return;
  }
  autoUpdater.autoDownload = false; // we drive the download ourselves (retry / stall watchdog)
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("checking-for-update", () => !upd.active && send({ state: "checking" }));
  autoUpdater.on("update-available", (i) => {
    const file = (i.files || []).find((f) => f && f.size) || {};
    upd.info = { version: i.version, total: file.size || 0 };
    send({ state: "available", version: i.version, total: upd.info.total, percent: 0 });
    void downloadLoop();
  });
  autoUpdater.on("update-not-available", () => send({ state: "uptodate" }));
  autoUpdater.on("download-progress", (p) => {
    upd.progress = p;
    upd.flag = null;
    upd.lastProgressAt = Date.now();
    send({ state: "downloading", percent: p.percent, transferred: p.transferred, total: p.total, bytesPerSecond: p.bytesPerSecond });
    updateTray();
  });
  autoUpdater.on("update-downloaded", (i) => {
    upd.ready = true;
    upd.flag = null;
    send({ state: "ready", version: i.version });
    // The player already closed the game → finish the job silently, don't relaunch.
    if (upd.background || !win || win.isDestroyed() || !win.isVisible()) {
      quitting = true;
      autoUpdater.quitAndInstall(true, false);
    }
  });
  autoUpdater.on("error", () => !upd.active && send({ state: "error" }));

  // watchdog: a connection that silently died must not freeze the download
  setInterval(() => {
    if (!upd.active || upd.ready) return;
    const silent = Date.now() - upd.lastProgressAt;
    if (silent > STALL_MS && net.isOnline() && upd.cancel) {
      upd.lastProgressAt = Date.now();
      upd.cancel();
    }
    if (upd.background && silent > BACKGROUND_GIVE_UP_MS) app.quit();
  }, 5000);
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
  // Closing the window while an update is downloading must not kill the download:
  // hide the window and finish in the background (tray icon lets the player bring it back or quit).
  win.on("close", (e) => {
    if (quitting || !upd.active || upd.ready) return;
    e.preventDefault();
    upd.background = true;
    win.hide();
    showTray();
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

app.on("window-all-closed", () => {
  if (!upd.background) app.quit();
});
