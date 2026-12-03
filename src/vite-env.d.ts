/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Unique id of this build (git commit SHA in CI) */
  readonly VITE_BUILD_ID?: string;
  /** Public URL of the GitHub Pages site that hosts version.json + bundle.zip */
  readonly VITE_UPDATE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface DesktopUpdateEvent {
  state: "checking" | "available" | "downloading" | "ready" | "uptodate" | "error";
  percent?: number;
  version?: string;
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
