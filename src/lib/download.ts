/**
 * Resumable-style streaming download with real byte progress, a stall watchdog
 * and SHA-256 verification. Used by the browser/PWA updater (and testable in Node).
 */
export interface DownloadOptions {
  url: string;
  /** expected decoded size in bytes (from version.json) – 0 if unknown */
  expectedSize?: number;
  /** expected SHA-256 (hex) of the decoded body */
  sha256?: string;
  /** abort if no byte arrives for this long */
  stallMs?: number;
  signal?: AbortSignal;
  onProgress: (loaded: number, total: number) => void;
}

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function streamDownload(o: DownloadOptions): Promise<Uint8Array> {
  const stallMs = o.stallMs ?? 30_000;
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  o.signal?.addEventListener("abort", onAbort);
  let stalled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      ctl.abort();
    }, stallMs);
  };
  try {
    arm();
    const res = await fetch(o.url, { cache: "reload", credentials: "omit", signal: ctl.signal });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const header = Number(res.headers.get("content-length")) || 0;
    const total = o.expectedSize || header;
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      arm();
      chunks.push(value);
      loaded += value.byteLength;
      o.onProgress(loaded, total || loaded);
    }
    const out = new Uint8Array(loaded);
    let at = 0;
    for (const c of chunks) {
      out.set(c, at);
      at += c.byteLength;
    }
    if (o.expectedSize && loaded !== o.expectedSize) throw new Error("size mismatch");
    if (o.sha256) {
      const got = await sha256Hex(out.buffer as ArrayBuffer);
      if (got !== o.sha256.toLowerCase()) throw new Error("checksum mismatch");
    }
    o.onProgress(loaded, total || loaded);
    return out;
  } catch (e) {
    if (stalled) throw new Error("stalled");
    throw e;
  } finally {
    clearTimeout(timer);
    o.signal?.removeEventListener("abort", onAbort);
  }
}
