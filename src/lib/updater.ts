import { useCallback, useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { CapacitorUpdater } from "@capgo/capacitor-updater";

/**
 * Automatic updates – one hook, three platforms:
 *
 *  • Windows (.exe / Electron)  → electron-updater pulls new releases from GitHub Releases
 *  • Android (.apk / Capacitor) → downloads bundle.zip from GitHub Pages (OTA, no reinstall)
 *  • Browser / PWA              → polls version.json; the service worker refreshes the cache
 *
 * Everything is silent & optional: with no internet the app simply keeps working.
 */
export type UpdateState = "idle" | "checking" | "downloading" | "ready" | "uptodate";

export const BUILD_ID = import.meta.env.VITE_BUILD_ID || "dev";
// Updates are only ever fetched over HTTPS – a plain-http URL is ignored.
const RAW_URL = (import.meta.env.VITE_UPDATE_URL || "").replace(/\/$/, "");
const UPDATE_URL = /^https:\/\//.test(RAW_URL) ? RAW_URL : "";

const SAFE_VERSION = /^[A-Za-z0-9._-]{1,64}$/;
const SAFE_SHA256 = /^[a-f0-9]{64}$/i;

const isNative = Capacitor.isNativePlatform();
const isDesktop = typeof window !== "undefined" && !!window.desktop;

const withTimeout = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

interface RemoteInfo {
  version: string;
  /** SHA-256 of bundle.zip, published by the build pipeline */
  checksum?: string;
}

async function fetchRemote(base: string): Promise<RemoteInfo | null> {
  try {
    const res = await withTimeout(fetch(`${base}/version.json?t=${Date.now()}`, { cache: "no-store", credentials: "omit" }), 8000);
    if (!res.ok) return null;
    const j = (await res.json()) as { version?: unknown; checksum?: unknown };
    if (typeof j.version !== "string" || !SAFE_VERSION.test(j.version)) return null;
    const checksum = typeof j.checksum === "string" && SAFE_SHA256.test(j.checksum) ? j.checksum.toLowerCase() : undefined;
    return { version: j.version, checksum };
  } catch {
    return null;
  }
}

export function useAutoUpdate(idle: boolean) {
  const [state, setState] = useState<UpdateState>("idle");
  const [percent, setPercent] = useState<number | undefined>();
  const applyRef = useRef<(() => void) | null>(null);
  const nextRef = useRef<(() => void) | null>(null);
  const busy = useRef(false);

  const check = useCallback(async () => {
    if (busy.current || !navigator.onLine) return;
    busy.current = true;
    try {
      // ── Windows / Electron ────────────────────────────────
      if (isDesktop) {
        window.desktop!.checkUpdate();
        return;
      }

      // ── Android / Capacitor (OTA) ─────────────────────────
      if (isNative) {
        if (!UPDATE_URL) return;
        setState("checking");
        const remote = await fetchRemote(UPDATE_URL);
        const cur = await CapacitorUpdater.current();
        const curVersion = cur.bundle.version === "builtin" ? BUILD_ID : cur.bundle.version;
        if (!remote || remote.version === curVersion) {
          setState("uptodate");
          return;
        }
        // Never install code that cannot be verified: no checksum → no update.
        if (!remote.checksum) {
          setState("idle");
          return;
        }
        setState("downloading");
        const bundle = await CapacitorUpdater.download({
          url: `${UPDATE_URL}/bundle.zip`,
          version: remote.version,
          checksum: remote.checksum,
        });
        applyRef.current = () => void CapacitorUpdater.set({ id: bundle.id });
        nextRef.current = () => void CapacitorUpdater.next({ id: bundle.id });
        setState("ready");
        return;
      }

      // ── Browser / PWA ─────────────────────────────────────
      if (BUILD_ID === "dev") return;
      const remoteInfo = await fetchRemote(`${location.origin}${location.pathname.replace(/[^/]*$/, "").replace(/\/$/, "")}`);
      const remote = remoteInfo?.version;
      if (!remote) return;
      if (remote !== BUILD_ID) {
        const reg = await navigator.serviceWorker?.getRegistration();
        await reg?.update();
        applyRef.current = () => location.reload();
        setState("ready");
      } else setState("uptodate");
    } catch (e) {
      console.warn("[update] failed", e);
      setState("idle");
    } finally {
      busy.current = false;
    }
  }, []);

  // Electron events
  useEffect(() => {
    if (!isDesktop) return;
    window.desktop!.onUpdate((e) => {
      if (e.state === "ready") {
        applyRef.current = () => window.desktop!.installUpdate();
        setState("ready");
      } else if (e.state === "downloading" || e.state === "available") {
        setPercent(e.percent);
        setState("downloading");
      } else if (e.state === "checking") setState("checking");
      else if (e.state === "uptodate") setState("uptodate");
      else setState("idle");
    });
  }, []);

  // Native: confirm the running bundle is healthy (otherwise Capgo rolls back)
  useEffect(() => {
    if (isNative) void CapacitorUpdater.notifyAppReady();
  }, []);

  // Check on launch, when connectivity returns, and periodically
  useEffect(() => {
    const first = setTimeout(check, 2500);
    const iv = setInterval(check, 15 * 60 * 1000);
    window.addEventListener("online", check);
    return () => {
      clearTimeout(first);
      clearInterval(iv);
      window.removeEventListener("online", check);
    };
  }, [check]);

  // Apply automatically as soon as the user isn't in the middle of a game
  useEffect(() => {
    if (state === "ready" && idle) applyRef.current?.();
    else if (state === "ready") nextRef.current?.();
  }, [state, idle]);

  const apply = useCallback(() => applyRef.current?.(), []);
  return { state, percent, apply };
}
