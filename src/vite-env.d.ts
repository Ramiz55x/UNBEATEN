/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Unique id of this build (git commit SHA in CI) */
  readonly VITE_BUILD_ID?: string;
  /** Public URL of the GitHub Pages site that hosts version.json + bundle.zip */
  readonly VITE_UPDATE_URL?: string;
  /** GitHub Release download address (…/releases/latest/download) – second update channel for the phone */
  readonly VITE_RELEASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface DesktopUpdateEvent {
  state: "checking" | "available" | "downloading" | "retrying" | "offline" | "ready" | "uptodate" | "error";
  percent?: number;
  version?: string;
  /** bytes received so far */
  transferred?: number;
  /** total bytes of the update */
  total?: number;
  bytesPerSecond?: number;
  attempt?: number;
}

interface Window {
  /** Exposed by the Electron preload script (Windows .exe build) */
  desktop?: {
    platform: string;
    appVersion: () => Promise<string>;
    onUpdate: (cb: (e: DesktopUpdateEvent) => void) => void;
    installUpdate: () => void;
    checkUpdate: () => void;
  };
}
