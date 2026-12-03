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
const UPDATE_URL = (import.meta.env.VITE_UPDATE_URL || "").replace(/\/$/, "");

const isNative = Capacitor.isNativePlatform();
const isDesktop = typeof window !== "undefined" && !!window.desktop;

const withTimeout = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

async function fetchRemoteVersion(base: string): Promise<string | null> {
  try {
    const res = await withTimeout(fetch(`${base}/version.json?t=${Date.now()}`, { cache: "no-store" }), 8000);
    if (!res.ok) return null;
    const j = (await res.json()) as { version?: string };
    return j.version ?? null;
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
        const remote = await fetchRemoteVersion(UPDATE_URL);
        const cur = await CapacitorUpdater.current();
        const curVersion = cur.bundle.version === "builtin" ? BUILD_ID : cur.bundle.version;
        if (!remote || remote === curVersion) {
          setState("uptodate");
          return;
        }
        setState("downloading");
        const bundle = await CapacitorUpdater.download({ url: `${UPDATE_URL}/bundle.zip`, version: remote });
        applyRef.current = () => void CapacitorUpdater.set({ id: bundle.id });
        nextRef.current = () => void CapacitorUpdater.next({ id: bundle.id });
        setState("ready");
        return;
      }

      // ── Browser / PWA ─────────────────────────────────────
      if (BUILD_ID === "dev") return;
      const remote = await fetchRemoteVersion(`${location.origin}${location.pathname.replace(/[^/]*$/, "").replace(/\/$/, "")}`);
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
