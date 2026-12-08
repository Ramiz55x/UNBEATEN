/**
 * Resumable streaming download with real byte progress, a stall watchdog and SHA-256 verification.
 * Used by the browser/PWA updater.
 *
 * Resume: the bytes already received live in a `DownloadState` that the caller keeps between attempts.
 * After a failure / lost connection the next attempt asks the server for `Range: bytes=<loaded>-` and
 * continues from there. If the server (or a CDN) can't honour the range cleanly (no 206, compressed body,
 * wrong offset) the download falls back to starting over – it never glues together mismatched bytes.
 */
export interface DownloadState {
  chunks: Uint8Array[];
  loaded: number;
}

export const newDownloadState = (): DownloadState => ({ chunks: [], loaded: 0 });

export interface DownloadOptions {
  url: string;
  /** expected decoded size in bytes (from version.json) – 0 if unknown */
  expectedSize?: number;
  /** expected SHA-256 (hex) of the decoded body */
  sha256?: string;
  /** abort if no byte arrives for this long */
  stallMs?: number;
  signal?: AbortSignal;
  /** bytes kept from earlier attempts – the download continues after them */
  state?: DownloadState;
  onProgress: (loaded: number, total: number) => void;
}

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}

function join(chunks: Uint8Array[], loaded: number): Uint8Array {
  const out = new Uint8Array(loaded);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

export async function streamDownload(o: DownloadOptions): Promise<Uint8Array> {
  const stallMs = o.stallMs ?? 30_000;
  const st = o.state ?? newDownloadState();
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
    // already complete from an earlier attempt (only verification failed / was interrupted)?
    if (!(o.expectedSize && st.loaded === o.expectedSize)) {
      const resumeFrom = st.loaded;
      arm();
      const res = await fetch(o.url, {
        cache: "reload",
        credentials: "omit",
        signal: ctl.signal,
        headers: resumeFrom > 0 ? { Range: `bytes=${resumeFrom}-` } : undefined,
      });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

      let total = o.expectedSize || 0;
      if (resumeFrom > 0) {
        const range = res.headers.get("content-range") || "";
        const m = /^bytes (\d+)-\d+\/(\d+|\*)$/.exec(range);
        const clean = res.status === 206 && !res.headers.get("content-encoding") && !!m && Number(m[1]) === resumeFrom;
        if (!clean) {
          // can't resume safely → start from zero with this (full) response, if it is one
          if (res.status !== 200) throw new Error("resume refused");
          st.chunks = [];
          st.loaded = 0;
        } else if (m && m[2] !== "*" && !total) {
          total = Number(m[2]);
        }
      }
      if (!total) total = Number(res.headers.get("content-length")) || 0;
      if (st.loaded === 0 && !total) total = 0;

      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        arm();
        st.chunks.push(value);
        st.loaded += value.byteLength;
        o.onProgress(st.loaded, total || st.loaded);
      }
    }

    if (o.expectedSize && st.loaded !== o.expectedSize) {
      // truncated body (connection dropped quietly): keep what we have and continue next attempt;
      // an oversized body means corrupt data → start over
      if (st.loaded > o.expectedSize) {
        st.chunks = [];
        st.loaded = 0;
      }
      throw new Error("size mismatch");
    }
    const out = join(st.chunks, st.loaded);
    if (o.sha256) {
      const got = await sha256Hex(out.buffer as ArrayBuffer);
      if (got !== o.sha256.toLowerCase()) {
        st.chunks = [];
        st.loaded = 0; // corrupt → never resume from bad bytes
        throw new Error("checksum mismatch");
      }
    }
    o.onProgress(st.loaded, o.expectedSize || st.loaded);
    return out;
  } catch (e) {
    if (stalled) throw new Error("stalled");
    throw e;
  } finally {
    clearTimeout(timer);
    o.signal?.removeEventListener("abort", onAbort);
  }
}
