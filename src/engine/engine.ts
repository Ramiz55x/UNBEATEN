import type { Level } from "./levels";

export interface SearchInfo {
  depth: number;
  /** centipawns from the side-to-move's point of view */
  cp?: number;
  /** mate in N (positive = side to move mates) */
  mate?: number;
  nps?: number;
  pv?: string;
}

export interface SearchResult {
  best: string | null;
  info: SearchInfo | null;
}

const ENGINE_URL = `${import.meta.env.BASE_URL}stockfish/stockfish.js`;

/**
 * Thin UCI wrapper around the bundled Stockfish WASM build (runs 100 % offline
 * inside a Web Worker – no network access is ever needed).
 */
export class Engine {
  private worker: Worker;
  private listeners = new Set<(line: string) => void>();
  private current: Promise<SearchResult> | null = null;
  readonly ready: Promise<void>;

  constructor() {
    this.worker = new Worker(ENGINE_URL);
    this.worker.onmessage = (e) => {
      const line = typeof e.data === "string" ? e.data : String(e.data);
      this.listeners.forEach((l) => l(line));
    };
    this.ready = this.handshake();
  }

  private send(cmd: string) {
    this.worker.postMessage(cmd);
  }

  private waitFor(match: (line: string) => boolean): Promise<void> {
    return new Promise((resolve) => {
      const l = (line: string) => {
        if (match(line)) {
          this.listeners.delete(l);
          resolve();
        }
      };
      this.listeners.add(l);
    });
  }

  private async handshake() {
    const uciok = this.waitFor((l) => l.startsWith("uciok"));
    this.send("uci");
    await uciok;
    await this.isReady();
  }

  private async isReady() {
    const ok = this.waitFor((l) => l.startsWith("readyok"));
    this.send("isready");
    await ok;
  }

  async newGame() {
    await this.ready;
    await this.stop();
    this.send("ucinewgame");
    await this.isReady();
  }

  async stop() {
    if (this.current) {
      this.send("stop");
      try {
        await this.current;
      } catch {
        /* ignore */
      }
    }
  }

  private configure(level: Level) {
    this.send(`setoption name Hash value ${level.hash}`);
    this.send(`setoption name Skill Level value ${level.skill}`);
    this.send(`setoption name UCI_LimitStrength value ${level.limitStrength ? "true" : "false"}`);
    if (level.limitStrength && level.uciElo) {
      this.send(`setoption name UCI_Elo value ${level.uciElo}`);
    }
  }

  async search(
    fen: string,
    level: Level,
    onInfo?: (info: SearchInfo) => void,
  ): Promise<SearchResult> {
    await this.ready;
    await this.stop();
    this.configure(level);
    this.send(`position fen ${fen}`);
    let go = `go movetime ${level.movetime}`;
    if (level.depth) go += ` depth ${level.depth}`;

    let last: SearchInfo | null = null;
    const promise = new Promise<SearchResult>((resolve) => {
      const l = (line: string) => {
        if (line.startsWith("info") && line.includes(" score ") && !line.includes("lowerbound") && !line.includes("upperbound")) {
          const depth = Number(/ depth (\d+)/.exec(line)?.[1] ?? 0);
          const cp = /score cp (-?\d+)/.exec(line)?.[1];
          const mate = /score mate (-?\d+)/.exec(line)?.[1];
          const nps = /nps (\d+)/.exec(line)?.[1];
          const pv = /\spv (.+)$/.exec(line)?.[1];
          last = {
            depth,
            cp: cp !== undefined ? Number(cp) : undefined,
            mate: mate !== undefined ? Number(mate) : undefined,
            nps: nps ? Number(nps) : undefined,
            pv,
          };
          onInfo?.(last);
        } else if (line.startsWith("bestmove")) {
          this.listeners.delete(l);
          const m = /bestmove (\S+)/.exec(line)?.[1];
          this.current = null;
          resolve({ best: m && m !== "(none)" ? m : null, info: last });
        }
      };
      this.listeners.add(l);
    });
    this.current = promise;
    this.send(go);
    return promise;
  }

  terminate() {
    this.listeners.clear();
    this.worker.terminate();
  }
}
