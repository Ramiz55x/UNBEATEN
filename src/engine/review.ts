import { Chess, type Move } from "chess.js";
import type { Engine } from "./engine";
import type { Level } from "./levels";

export type MoveClass = "best" | "excellent" | "good" | "inaccuracy" | "mistake" | "blunder";
export const CLASS_ORDER: MoveClass[] = ["best", "excellent", "good", "inaccuracy", "mistake", "blunder"];

export interface ReviewMove {
  san: string;
  uci: string;
  from: string;
  to: string;
  color: "w" | "b";
  cls: MoveClass;
  /** win-probability points lost by this move (0-100) */
  loss: number;
  accuracy: number;
  /** engine's preferred move (UCI) in the position *before* this move */
  bestUci: string | null;
  bestSan: string | null;
}

export interface ReviewResult {
  moves: ReviewMove[];
  /** White's winning chances (0-100) for every position, length = moves + 1 */
  winPct: number[];
  /** evaluation text for every position, from White's point of view */
  evalText: string[];
  accuracy: { w: number; b: number };
  counts: Record<"w" | "b", Record<MoveClass, number>>;
}

const MATE_CP = 10000;
const toWin = (cp: number) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);

function evalText(cp: number, mate?: number) {
  if (mate !== undefined) return `${mate > 0 ? "" : "-"}M${Math.abs(mate)}`;
  const v = cp / 100;
  return `${v > 0 ? "+" : ""}${v.toFixed(1)}`;
}

function classify(loss: number, isBest: boolean): MoveClass {
  if (isBest || loss < 0.4) return "best";
  if (loss < 2.5) return "excellent";
  if (loss < 6) return "good";
  if (loss < 12) return "inaccuracy";
  if (loss < 22) return "mistake";
  return "blunder";
}

const moveAccuracy = (loss: number) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));

/**
 * Runs Stockfish over every position of the game and grades each move
 * (win-probability loss, the same idea used by the big chess sites).
 */
export async function analyzeGame(
  pgn: string,
  engine: Engine,
  level: Level,
  onProgress: (done: number, total: number) => void,
  cancelled: () => boolean,
): Promise<ReviewResult | null> {
  const game = new Chess();
  game.loadPgn(pgn);
  const history = game.history({ verbose: true }) as Move[];

  const walker = new Chess();
  const fens = [walker.fen()];
  for (const m of history) {
    walker.move({ from: m.from, to: m.to, promotion: m.promotion });
    fens.push(walker.fen());
  }

  const total = fens.length;
  const winW: number[] = [];
  const texts: string[] = [];
  const bests: (string | null)[] = [];

  await engine.newGame();
  for (let i = 0; i < total; i++) {
    if (cancelled()) return null;
    const pos = new Chess(fens[i]);
    let cp = 0;
    let mate: number | undefined;
    let best: string | null = null;

    if (pos.isCheckmate()) {
      cp = pos.turn() === "w" ? -MATE_CP : MATE_CP;
      mate = 0;
    } else if (!pos.isGameOver()) {
      const res = await engine.search(fens[i], level);
      if (cancelled()) return null;
      best = res.best;
      const sign = pos.turn() === "w" ? 1 : -1;
      if (res.info?.mate !== undefined) {
        mate = res.info.mate * sign;
        cp = (mate > 0 ? 1 : -1) * (MATE_CP - Math.abs(mate) * 10);
      } else cp = (res.info?.cp ?? 0) * sign;
    }
    winW.push(toWin(cp));
    texts.push(mate === 0 ? "#" : evalText(cp, mate));
    bests.push(best);
    onProgress(i + 1, total);
  }

  const moves: ReviewMove[] = [];
  const counts = {
    w: { best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
    b: { best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
  } as ReviewResult["counts"];
  const accSum = { w: 0, b: 0 };
  const accN = { w: 0, b: 0 };

  history.forEach((m, i) => {
    const before = m.color === "w" ? winW[i] : 100 - winW[i];
    const after = m.color === "w" ? winW[i + 1] : 100 - winW[i + 1];
    const loss = Math.max(0, before - after);
    const uci = m.from + m.to + (m.promotion ?? "");
    const isBest = !!bests[i] && bests[i] === uci;
    const cls = classify(loss, isBest);
    const accuracy = isBest ? 100 : moveAccuracy(loss);

    let bestSan: string | null = null;
    const b = bests[i];
    if (b) {
      try {
        const tmp = new Chess(fens[i]);
        bestSan = tmp.move({ from: b.slice(0, 2), to: b.slice(2, 4), promotion: b.length > 4 ? b[4] : undefined }).san;
      } catch {
        bestSan = null;
      }
    }

    counts[m.color][cls]++;
    accSum[m.color] += accuracy;
    accN[m.color]++;
    moves.push({ san: m.san, uci, from: m.from, to: m.to, color: m.color, cls, loss, accuracy, bestUci: b, bestSan });
  });

  return {
    moves,
    winPct: winW,
    evalText: texts,
    accuracy: {
      w: accN.w ? accSum.w / accN.w : 100,
      b: accN.b ? accSum.b / accN.b : 100,
    },
    counts,
  };
}

/** short, fast level used for the review pass */
export const reviewLevel = (positions: number): Level => ({
  id: 0,
  key: "review",
  elo: null,
  limitStrength: false,
  skill: 20,
  movetime: positions > 90 ? 180 : positions > 50 ? 260 : 380,
  hash: 64,
});
