import { useEffect, useMemo, useSyncExternalStore } from "react";
import { Capacitor, CapacitorHttp } from "@capacitor/core";
import { CapacitorUpdater } from "@capgo/capacitor-updater";
import { newDownloadState, streamDownload } from "./download";

/**
 * UNBEATEN update engine
 * ──────────────────────
 * One singleton controller that lives OUTSIDE React, so a download never depends on which
 * screen is open (menu / game / review / update page) and is never restarted by a re-render.
 *
 *  • Windows (.exe / Electron) → the main process downloads with electron-updater, keeps going
 *                                (and retries) even when the window is closed, then installs.
 *  • Android (.apk / Capacitor) → Capgo downloads bundle.zip natively (OTA, no reinstall).
 *  • Browser / PWA              → streams the new index.html with real byte progress.
 *
 * Guarantees
 *  • No connection at launch  → no check, no update page, the game just opens.
 *  • Update found at launch   → blocking update page (size, bytes done/total, percent).
 *  • Never hangs              → stall watchdog + automatic retry with back-off + resume on reconnect.
 *  • Integrity                → SHA-256 verified (Capgo / web) – unverifiable code is never installed.
 */
export type UpdateState = "idle" | "checking" | "downloading" | "installing" | "ready" | "uptodate";

export interface UpdateSnapshot {
  state: UpdateState;
  /** 0‒100 */
  percent: number;
  /** bytes received so far */
  loaded: number;
  /** total bytes of the update (0 = unknown) */
  total: number;
  /** bytes per second (0 = unknown) */
  speed: number;
  version?: string;
  /** a download attempt failed / stalled and is being retried */
  retrying: boolean;
  /** waiting for the connection to come back */
  offline: boolean;
  /** consecutive failed attempts */
  attempt: number;
  /** progress arrives in coarse steps (Android) → the UI interpolates between them */
  coarse: boolean;
  /** still inside the start-up gate (first check) */
  launch: boolean;
  /** the user chose to continue while the update keeps downloading */
  dismissed: boolean;
  /** why the last check / download failed ("unreachable" | "unverified" | technical message) – null when fine */
  error: string | null;
}

export interface UpdateApi extends UpdateSnapshot {
  /** the full-screen update page should be shown */
  blocking: boolean;
  /** a download is running or finished and waiting to be installed */
  active: boolean;
  /** install the downloaded update now */
  apply: () => void;
  /** leave the update page; the download continues in the background */
  skip: () => void;
  /** check for an update right now (manual retry) */
  recheck: () => void;
}

export const BUILD_ID = import.meta.env.VITE_BUILD_ID || "dev";
// Updates are only ever fetched over HTTPS – a plain-http URL is ignored.
const RAW_URL = (import.meta.env.VITE_UPDATE_URL || "").replace(/\/$/, "");
const UPDATE_URL = /^https:\/\//.test(RAW_URL) ? RAW_URL : "";
// Second channel for the phone: the same files attached to the latest GitHub Release (the channel the Windows app
// already uses and that is known to work). Whichever channel published the newer build wins.
const RAW_REL = (import.meta.env.VITE_RELEASE_URL || "").replace(/\/$/, "");
const RELEASE_URL = /^https:\/\//.test(RAW_REL) ? RAW_REL : "";

const SAFE_VERSION = /^[A-Za-z0-9._-]{1,64}$/;
const SAFE_SHA256 = /^[a-f0-9]{64}$/i;

const isNative = Capacitor.isNativePlatform();
const isDesktop = typeof window !== "undefined" && !!window.desktop;
const DEMO = typeof location !== "undefined" ? new URLSearchParams(location.search).get("update-demo") : null;

const LAUNCH_CHECK_MS = 8000; // max time the start-up splash waits for the version check
const STALL_MS = 60_000; // no progress for this long = stalled → retry
const PERIODIC_MS = 15 * 60 * 1000;
const RESUME_CHECK_MS = 30_000; // coming back to the app re-checks, at most this often
const RETRY_DELAYS = [5_000, 20_000, 60_000, 180_000]; // quick re-checks after the server could not be reached
const APPLY_DELAY_MS = 900; // let the 100 % bar be seen before restarting

const withTimeout = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

interface RemoteInfo {
  version: string;
  /** where bundle.zip lives (the channel this info came from) */
  base: string;
  /** publish time (unix seconds) – used to pick the newest channel */
  time: number;
  /** SHA-256 of bundle.zip, published by the build pipeline */
  checksum?: string;
  /** size of bundle.zip in bytes (Android OTA) */
  size?: number;
  /** size / SHA-256 of index.html (browser) */
  webSize?: number;
  webChecksum?: string;
}

const posInt = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 && v < 2 ** 40 ? Math.floor(v) : undefined);
const sha = (v: unknown) => (typeof v === "string" && SAFE_SHA256.test(v) ? v.toLowerCase() : undefined);

async function fetchRemote(base: string, timeout = 8000): Promise<RemoteInfo | null> {
  try {
    const res = await withTimeout(fetch(`${base}/version.json?t=${Date.now()}`, { cache: "no-store", credentials: "omit" }), timeout);
    if (!res.ok) return null;
    const j = (await res.json()) as Record<string, unknown>;
    if (typeof j.version !== "string" || !SAFE_VERSION.test(j.version)) return null;
    return parseRemote(base, j);
  } catch {
    return null;
  }
}

function parseRemote(base: string, j: Record<string, unknown>): RemoteInfo | null {
  if (typeof j.version !== "string" || !SAFE_VERSION.test(j.version)) return null;
  return {
    version: j.version,
    base,
    time: posInt(j.time) ?? 0,
    checksum: sha(j.checksum),
    size: posInt(j.size),
    webSize: posInt(j.webSize),
    webChecksum: sha(j.webChecksum),
  };
}

/** Native HTTP (no CORS / CSP involved) – used for the GitHub Release channel, which redirects to another host. */
async function fetchRemoteNative(base: string, timeout = 10000): Promise<RemoteInfo | null> {
  try {
    const res = await withTimeout(
      CapacitorHttp.get({ url: `${base}/version.json`, headers: { "Cache-Control": "no-cache" }, connectTimeout: timeout, readTimeout: timeout }),
      timeout + 2000,
    );
    if (res.status < 200 || res.status >= 300) return null;
    const j = (typeof res.data === "string" ? JSON.parse(res.data) : res.data) as Record<string, unknown>;
    return j && typeof j === "object" ? parseRemote(base, j) : null;
  } catch {
    return null;
  }
}

/** Asks both channels at once and returns the most recently published build. */
async function fetchNewest(timeout: number): Promise<RemoteInfo | null> {
  const jobs: Promise<RemoteInfo | null>[] = [];
  if (UPDATE_URL) jobs.push(fetchRemote(UPDATE_URL, timeout));
  if (RELEASE_URL) jobs.push(fetchRemoteNative(RELEASE_URL, timeout));
  const found = (await Promise.all(jobs)).filter((r): r is RemoteInfo => !!r);
  if (!found.length) return null;
  return found.reduce((a, b) => (b.time > a.time ? b : a));
}

const INITIAL: UpdateSnapshot = {
  state: "idle",
  percent: 0,
  loaded: 0,
  total: 0,
  speed: 0,
  retrying: false,
  offline: false,
  attempt: 0,
  coarse: false,
  launch: true,
  dismissed: false,
  error: null,
};

class UpdateController {
  private s: UpdateSnapshot = INITIAL;
  private subs = new Set<() => void>();
  private started = false;
  private running = false;
  private idle = true;
  private applying = false;
  private nextCalled = false;
  private applyFn: (() => void) | null = null;
  private nextFn: (() => void) | null = null;
  private lastTick = 0;
  private lastLoaded = 0;
  private lastCheck = 0;
  private retryIdx = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  subscribe = (fn: () => void) => {
    this.subs.add(fn);
    return () => void this.subs.delete(fn);
  };
  getSnapshot = () => this.s;

  private set(p: Partial<UpdateSnapshot>) {
    this.s = { ...this.s, ...p };
    this.subs.forEach((f) => f());
  }

  // ───────────────────────── public ─────────────────────────
  start() {
    if (this.started) return;
    this.started = true;

    if (isNative) void CapacitorUpdater.notifyAppReady().catch(() => undefined); // otherwise Capgo rolls back
    if (isDesktop) this.listenDesktop();

    window.addEventListener("online", () => void this.check());
    setInterval(() => void this.check(), PERIODIC_MS);
    // Phones keep the app alive in the background for days and freeze its timers, so a start-up check and a
    // 15-minute timer are not enough: check again every time the player comes back to the app.
    const resume = () => {
      if (document.hidden || Date.now() - this.lastCheck < RESUME_CHECK_MS) return;
      void this.check();
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("focus", resume);

    // Offline at launch → no check, no update page: the game simply opens.
    if (!navigator.onLine && !DEMO) {
      this.set({ launch: false });
      return;
    }
    // Safety net: the start-up splash can never block longer than the version check may take.
    setTimeout(() => {
      if (this.s.launch && this.s.state === "checking") this.set({ launch: false, state: "idle" });
    }, LAUNCH_CHECK_MS + 1500);
    void this.check();
  }

  setIdle(idle: boolean) {
    this.idle = idle;
    this.maybeApply();
  }

  apply = () => {
    if (this.s.state === "ready") this.install();
  };

  skip = () => this.set({ dismissed: true, launch: false });

  /** manual "check now" (the status line in the menu) */
  recheck = () => {
    this.retryIdx = 0;
    void this.check();
  };

  // ───────────────────────── check ─────────────────────────
  async check() {
    if (this.running) return;
    const busy = this.s.state === "downloading" || this.s.state === "ready" || this.s.state === "installing";
    if (busy) {
      if (isDesktop) window.desktop!.checkUpdate(); // main re-sends its current state
      return;
    }
    if (!navigator.onLine && !DEMO) {
      if (this.s.launch) this.set({ launch: false });
      return;
    }
    this.running = true;
    this.lastCheck = Date.now();
    try {
      if (DEMO) await this.runDemo();
      else if (isDesktop) this.runDesktop();
      else if (isNative) await this.runNative();
      else await this.runWeb();
    } catch (e) {
      console.warn("[update] check failed", e);
      this.finish("idle", e instanceof Error ? e.message : String(e));
    } finally {
      this.running = false;
    }
  }

  private finish(state: UpdateState, error: string | null = null) {
    this.set({ state, launch: false, retrying: false, offline: false, attempt: 0, error });
    // the version file could not be fetched (weak signal, GitHub hiccup…): try again soon instead of in 15 minutes
    if (error === "unreachable" || (error && state === "idle")) this.scheduleRetry();
    else this.retryIdx = 0;
  }

  private scheduleRetry() {
    if (this.retryTimer || this.retryIdx >= RETRY_DELAYS.length) return;
    const wait = RETRY_DELAYS[this.retryIdx++];
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.check();
    }, wait);
  }

  private found(version: string, total: number, coarse: boolean) {
    this.lastTick = 0;
    this.lastLoaded = 0;
    this.set({ state: "downloading", version, total, loaded: 0, percent: 0, speed: 0, coarse, retrying: false, offline: false, attempt: 0, error: null });
  }

  private progress(loaded: number, total: number) {
    const now = performance.now();
    let speed = this.s.speed;
    if (this.lastTick && now > this.lastTick) {
      const inst = ((loaded - this.lastLoaded) / (now - this.lastTick)) * 1000;
      if (inst >= 0) speed = speed ? speed * 0.7 + inst * 0.3 : inst;
    }
    this.lastTick = now;
    this.lastLoaded = loaded;
    const t = total || this.s.total;
    this.set({ loaded, total: t, percent: t ? Math.min(100, (loaded / t) * 100) : this.s.percent, speed, retrying: false, offline: false });
  }

  private completed() {
    const total = this.s.total || this.s.loaded;
    this.set({ state: "ready", percent: 100, loaded: total, total, speed: 0, retrying: false, offline: false, attempt: 0, error: null });
    this.maybeApply();
  }

  /** Install automatically: at launch (update page) or whenever the player is in the menu. */
  private maybeApply() {
    if (this.s.state !== "ready" || this.applying) return;
    if ((this.s.launch && !this.s.dismissed) || this.idle) {
      this.applying = true;
      this.set({ state: "installing" });
      setTimeout(() => this.install(), APPLY_DELAY_MS);
    } else if (!this.nextCalled) {
      // in the middle of a game: install on the next start, never interrupt the player
      this.nextCalled = true;
      try {
        this.nextFn?.();
      } catch {
        /* ignore */
      }
    }
  }

  private install() {
    try {
      this.applying = true;
      this.applyFn?.();
    } catch (e) {
      console.warn("[update] install failed", e);
      this.applying = false;
      this.set({ state: "ready" });
    }
  }

  // ───────────────────── retry / connectivity ─────────────────────
  private sleepOrOnline(ms: number) {
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(t);
        window.removeEventListener("online", done);
        resolve();
      };
      const t = setTimeout(done, ms);
      window.addEventListener("online", done);
    });
  }

  private async waitOnline() {
    while (!navigator.onLine) await this.sleepOrOnline(5000);
  }

  /** Runs `fn` until it succeeds: waits for the connection, retries with back-off, never gives up. */
  private async withRetry<T>(fn: () => Promise<T>): Promise<T> {
    let attempt = 0;
    let dead = 0; // consecutive failed attempts that brought no new bytes
    for (;;) {
      if (!navigator.onLine && !DEMO) {
        this.set({ offline: true, retrying: false });
        await this.waitOnline();
        this.set({ offline: false });
      }
      const before = this.s.loaded;
      try {
        const r = await fn();
        this.set({ retrying: false, offline: false, attempt: 0, error: null });
        return r;
      } catch (e) {
        attempt++;
        dead = this.s.loaded > before ? 0 : dead + 1;
        console.warn(`[update] attempt ${attempt} failed`, e);
        // navigator.onLine says "online" on a dead Wi-Fi / captive portal → two empty attempts in a row = connection lost
        const lost = !navigator.onLine || dead >= 2;
        this.set({ retrying: !lost, offline: lost, attempt, error: e instanceof Error ? e.message : String(e) });
        await this.sleepOrOnline(Math.min(15_000, 1500 * 2 ** Math.min(dead, 4)));
      }
    }
  }

  // ───────────────────── Android / Capacitor ─────────────────────
  private async runNative() {
    if (!UPDATE_URL && !RELEASE_URL) return this.finish("idle", "no-url"); // the APK was built without an update address
    this.set({ state: "checking" });
    // a long start-up splash must not eat the whole time budget: the first try is short, the next ones are patient
    let remote = await fetchNewest(this.s.launch ? LAUNCH_CHECK_MS : 8000);
    if (!remote && !this.s.launch) remote = await fetchNewest(8000);
    const cur = await CapacitorUpdater.current();
    const curVersion = cur.bundle.version === "builtin" ? BUILD_ID : cur.bundle.version;
    if (!remote) return this.finish("idle", "unreachable");
    if (remote.version === curVersion) return this.finish("uptodate");
    // Never install code that cannot be verified: no checksum → no update.
    if (!remote.checksum) return this.finish("idle", "unverified");

    this.found(remote.version, remote.size ?? 0, true);
    const bundle = await this.withRetry(() => this.downloadNative(remote));
    this.applyFn = () => void CapacitorUpdater.set({ id: bundle.id });
    this.nextFn = () => void CapacitorUpdater.next({ id: bundle.id });
    this.completed();
  }

  private async downloadNative(remote: RemoteInfo): Promise<{ id: string }> {
    // A previous attempt (or a previous launch) may already have finished this bundle.
    try {
      const l = (await CapacitorUpdater.list()) as unknown as { bundles?: { id: string; version: string; status: string }[] };
      const hit = l.bundles?.find((b) => b.version === remote.version && (b.status === "pending" || b.status === "success"));
      if (hit) return hit;
    } catch {
      /* list() unavailable → just download */
    }

    // Capgo: "ensure the download occurs while the app is active, or it may fail" → wait until the app is in front
    while (document.hidden) await new Promise<void>((r) => setTimeout(r, 1000));

    let last = Date.now();
    const onVisible = () => {
      if (!document.hidden) last = Date.now(); // timers are throttled in the background – don't count that as a stall
    };
    document.addEventListener("visibilitychange", onVisible);
    const handle = await CapacitorUpdater.addListener("download", (e: { percent?: number }) => {
      last = Date.now();
      const p = typeof e.percent === "number" ? Math.max(0, Math.min(100, e.percent)) : 0;
      this.progress((this.s.total * p) / 100, this.s.total);
      this.set({ percent: p });
    });
    let iv: ReturnType<typeof setInterval> | undefined;
    try {
      const stall = new Promise<never>((_, rej) => {
        iv = setInterval(() => {
          if (Date.now() - last > STALL_MS) rej(new Error("stalled"));
        }, 5000);
      });
      const dl = CapacitorUpdater.download({ url: `${remote.base}/bundle.zip`, version: remote.version, checksum: remote.checksum });
      dl.catch(() => undefined); // a late rejection after a stall must not become "unhandled"
      return await Promise.race([dl, stall]);
    } finally {
      clearInterval(iv);
      document.removeEventListener("visibilitychange", onVisible);
      void handle.remove();
    }
  }

  // ───────────────────── Browser / PWA ─────────────────────
  private async runWeb() {
    if (BUILD_ID === "dev") return this.finish("idle");
    this.set({ state: "checking" });
    const base = `${location.origin}${location.pathname.replace(/[^/]*$/, "").replace(/\/$/, "")}`;
    const remote = await fetchRemote(base, this.s.launch ? LAUNCH_CHECK_MS : 8000);
    if (!remote) return this.finish("idle", "unreachable");
    if (remote.version === BUILD_ID) return this.finish("uptodate");
    // guard against a reload loop if a CDN keeps serving the old build
    try {
      if (sessionStorage.getItem("unbeaten.upd") === remote.version) return this.finish("idle");
    } catch {
      /* storage blocked */
    }

    this.found(remote.version, remote.webSize ?? 0, false);
    const state = newDownloadState(); // survives every retry → a dropped connection continues where it stopped
    const html = await this.withRetry(() =>
      streamDownload({
        url: `${base}/index.html?v=${encodeURIComponent(remote.version)}`,
        expectedSize: remote.webSize,
        sha256: remote.webChecksum,
        stallMs: 30_000,
        state,
        onProgress: (l, t) => this.progress(l, t),
      }),
    );
    // keep the verified copy: even if the connection dies again right before the reload, the new version opens
    try {
      const cache = await caches.open("unbeaten-app-v3");
      const mk = () => new Response(html as BlobPart, { headers: { "content-type": "text/html; charset=utf-8" } });
      await Promise.all([cache.put(`${base}/`, mk()), cache.put(`${base}/index.html`, mk())]);
    } catch {
      /* Cache API unavailable → the reload fetches it again */
    }
    void navigator.serviceWorker?.getRegistration().then((r) => r?.update());
    this.applyFn = () => {
      try {
        sessionStorage.setItem("unbeaten.upd", remote.version);
      } catch {
        /* ignore */
      }
      location.reload();
    };
    this.completed();
  }

  // ───────────────────── Windows / Electron ─────────────────────
  private runDesktop() {
    this.set({ state: "checking" });
    window.desktop!.checkUpdate();
    // main replies within milliseconds; if it never does (dev build) don't hold the start-up gate
    setTimeout(() => {
      if (this.s.state === "checking") this.finish("idle");
    }, LAUNCH_CHECK_MS);
  }

  private listenDesktop() {
    window.desktop!.onUpdate((e) => {
      switch (e.state) {
        case "checking":
          if (this.s.state === "idle" || this.s.state === "uptodate") this.set({ state: "checking" });
          break;
        case "available":
          this.found(e.version ?? "", e.total ?? 0, false);
          break;
        case "downloading":
          if (this.s.state !== "downloading") this.found(e.version ?? this.s.version ?? "", e.total ?? 0, false);
          this.set({
            loaded: e.transferred ?? this.s.loaded,
            total: e.total ?? this.s.total,
            percent: e.percent ?? this.s.percent,
            speed: e.bytesPerSecond ?? 0,
            retrying: false,
            offline: false,
            attempt: 0,
          });
          break;
        case "retrying":
          this.set({ retrying: true, offline: false, attempt: e.attempt ?? this.s.attempt + 1 });
          break;
        case "offline":
          this.set({ offline: true, retrying: false });
          break;
        case "ready":
          this.applyFn = () => window.desktop!.installUpdate();
          this.nextFn = null; // electron-updater installs on quit by itself
          this.completed();
          break;
        case "uptodate":
          this.finish("uptodate");
          break;
        default:
          // "error" with nothing to download (check failed): just open the game
          if (this.s.state !== "downloading") this.finish("idle");
          else this.set({ retrying: true });
      }
    });
  }

  // ───────────────────── demo (?update-demo) ─────────────────────
  /** Preview of the update page without a server:  index.html?update-demo=1   (…=fail simulates an interruption) */
  private async runDemo() {
    const total = 500 * 1024;
    this.set({ state: "checking" });
    await new Promise((r) => setTimeout(r, 700));
    this.found("demo", total, false);
    let loaded = 0;
    let failed = DEMO !== "fail";
    while (loaded < total) {
      await new Promise((r) => setTimeout(r, 120));
      if (!failed && loaded > total * 0.4) {
        failed = true;
        this.set({ retrying: true, attempt: 1 });
        await new Promise((r) => setTimeout(r, 4000));
      }
      loaded = Math.min(total, loaded + 6000 + Math.random() * 14000);
      this.progress(loaded, total);
    }
    this.applyFn = () => {
      this.applying = false;
      this.finish("uptodate");
    };
    this.completed();
  }
}

export const updater = new UpdateController();

const isActive = (s: UpdateSnapshot) => s.state === "downloading" || s.state === "ready" || s.state === "installing";

export function useAutoUpdate(idle: boolean): UpdateApi {
  const snap = useSyncExternalStore(updater.subscribe, updater.getSnapshot, updater.getSnapshot);
  useEffect(() => updater.start(), []);
  useEffect(() => updater.setIdle(idle), [idle]);
  return useMemo(() => {
    const active = isActive(snap);
    const blocking = snap.launch && !snap.dismissed && (snap.state === "checking" || active);
    return { ...snap, active, blocking, apply: updater.apply, skip: updater.skip, recheck: updater.recheck };
  }, [snap]);
}
