import { Chess, type Move, type PieceSymbol } from "chess.js";

/**
 * Tiny chess "AI vs AI" used only on the update page.
 *
 * It deliberately does NOT use Stockfish: it is a 2-ply alpha-beta searcher over a handful of
 * candidate moves (~300 nodes per move), so it costs next to nothing on a phone while a
 * download is running. Every game is different: random opening line, random pair of
 * "personalities" and a little evaluation noise.
 */
export interface Style {
  id: "aggressive" | "positional" | "tactical" | "solid" | "wild";
  /** bonus for advancing pawns / pieces towards the enemy */
  push: number;
  /** bonus for controlling the centre */
  centre: number;
  /** random noise (centipawns) added to every candidate */
  noise: number;
  /** bonus for giving check / capturing */
  bite: number;
}

export const STYLES: Style[] = [
  { id: "aggressive", push: 9, centre: 4, noise: 38, bite: 26 },
  { id: "positional", push: 3, centre: 10, noise: 22, bite: 6 },
  { id: "tactical", push: 5, centre: 6, noise: 28, bite: 18 },
  { id: "solid", push: 2, centre: 8, noise: 16, bite: 4 },
  { id: "wild", push: 7, centre: 3, noise: 70, bite: 22 },
];

const NAMES = [
  "Atlas", "Orion", "Nova", "Zephyr", "Titan", "Lynx", "Cipher", "Phoenix",
  "Vega", "Raven", "Sirius", "Apollo", "Echo", "Falcon", "Quasar", "Helix",
  "Kepler", "Onyx", "Saturn", "Comet",
];

export interface Player {
  name: string;
  style: Style;
}

export interface DemoGame {
  chess: Chess;
  white: Player;
  black: Player;
  /** half-moves played (including the random opening) */
  ply: number;
}

export type DemoResult = { kind: "mate"; winner: "w" | "b" } | { kind: "draw"; why: "stalemate" | "repetition" | "material" | "fifty" | "limit" };

const MAX_PLY = 170;

const OPENINGS: string[][] = [
  ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Ba4", "Nf6"],
  ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6"],
  ["e4", "e6", "d4", "d5", "Nc3", "Nf6"],
  ["e4", "c6", "d4", "d5", "Nc3", "dxe4", "Nxe4"],
  ["d4", "d5", "c4", "e6", "Nc3", "Nf6", "Bg5"],
  ["d4", "Nf6", "c4", "g6", "Nc3", "Bg7", "e4", "d6"],
  ["d4", "Nf6", "c4", "e6", "Nc3", "Bb4"],
  ["Nf3", "d5", "g3", "Nf6", "Bg2", "e6"],
  ["c4", "e5", "Nc3", "Nf6", "Nf3", "Nc6"],
  ["e4", "e5", "f4", "exf4", "Nf3", "g5"],
  ["e4", "d5", "exd5", "Qxd5", "Nc3", "Qa5"],
  ["e4", "e5", "Nf3", "Nf6", "Nxe5", "d6", "Nf3", "Nxe4"],
  ["d4", "f5", "g3", "Nf6", "Bg2", "e6"],
  ["e4", "g6", "d4", "Bg7", "Nc3", "d6"],
  ["b3", "e5", "Bb2", "Nc6", "e3", "d5"],
  ["e4", "e5", "Nc3", "Nf6", "f4", "d5"],
];

const rnd = (n: number) => Math.floor(Math.random() * n);
const pick = <T,>(a: readonly T[]) => a[rnd(a.length)];

const VALUE: Record<PieceSymbol, number> = { p: 100, n: 320, b: 335, r: 500, q: 920, k: 0 };

export function newDemoGame(): DemoGame {
  const chess = new Chess();
  const [a, b] = [rnd(NAMES.length), rnd(NAMES.length - 1)];
  const n1 = NAMES[a];
  const n2 = NAMES[b >= a ? b + 1 : b];
  const white: Player = { name: n1, style: pick(STYLES) };
  const black: Player = { name: n2, style: pick(STYLES) };

  // random opening line, cut at a random length → every game leaves the book at a different point
  const line = pick(OPENINGS);
  const len = 2 + rnd(line.length - 1);
  for (let i = 0; i < len; i++) {
    try {
      chess.move(line[i]);
    } catch {
      break;
    }
  }
  return { chess, white, black, ply: chess.history().length };
}

/** static evaluation, centipawns, from WHITE's point of view */
function evaluate(chess: Chess, wStyle: Style, bStyle: Style): number {
  const board = chess.board();
  let score = 0;
  let material = 0;
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (!p) continue;
      const st = p.color === "w" ? wStyle : bStyle;
      const sign = p.color === "w" ? 1 : -1;
      const rank = p.color === "w" ? 7 - r : r; // 0 = own back rank
      const dc = Math.abs(3.5 - f) + Math.abs(3.5 - r); // distance from centre (1 … 7)
      let v = VALUE[p.type];
      if (p.type === "p") {
        v += rank * st.push + (4 - dc) * st.centre * 0.6;
      } else if (p.type === "n" || p.type === "b") {
        v += (4 - dc) * st.centre * 1.4 + (rank > 0 ? 6 : -8); // develop minor pieces
      } else if (p.type === "q") {
        v += (4 - dc) * st.centre * 0.4;
      } else if (p.type === "r") {
        v += rank === 6 ? 14 : 0;
      }
      if (p.type !== "k") material += VALUE[p.type];
      score += sign * v;
    }
  }
  // king: hide it in the middlegame, bring it out in the endgame
  const endgame = material < 2600;
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (!p || p.type !== "k") continue;
      const sign = p.color === "w" ? 1 : -1;
      const rank = p.color === "w" ? 7 - r : r;
      const dc = Math.abs(3.5 - f) + Math.abs(3.5 - r);
      score += sign * (endgame ? (4 - dc) * 10 : (rank === 0 ? 22 : -rank * 18) + (f <= 2 || f >= 6 ? 10 : 0));
    }
  }
  return score;
}

const MATE = 100000;

function order(a: Move, b: Move): number {
  const s = (m: Move) => (m.captured ? 10 * VALUE[m.captured] - VALUE[m.piece] : 0) + (m.promotion ? 800 : 0) + (m.san.includes("+") ? 40 : 0);
  return s(b) - s(a);
}

function negamax(chess: Chess, depth: number, alpha: number, beta: number, ws: Style, bs: Style): number {
  const moves = chess.moves({ verbose: true });
  if (moves.length === 0) return chess.isCheckmate() ? -MATE - depth : 0;
  if (depth === 0) {
    const e = evaluate(chess, ws, bs);
    return chess.turn() === "w" ? e : -e;
  }
  moves.sort(order);
  let best = -Infinity;
  for (const m of moves) {
    chess.move({ from: m.from, to: m.to, promotion: m.promotion });
    const sc = -negamax(chess, depth - 1, -beta, -alpha, ws, bs);
    chess.undo();
    if (sc > best) best = sc;
    if (sc > alpha) alpha = sc;
    if (alpha >= beta) break;
  }
  return best;
}

function chooseMove(g: DemoGame): Move | null {
  const { chess } = g;
  const me = chess.turn() === "w" ? g.white : g.black;
  const moves = chess.moves({ verbose: true });
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];

  moves.sort(order);
  // most promising 11 moves + 3 random "creative" ones → keeps the search tiny and the games varied
  const cands = moves.slice(0, 11);
  for (let i = 0; i < 3 && moves.length > cands.length; i++) {
    const m = pick(moves);
    if (!cands.includes(m)) cands.push(m);
  }

  let best: Move = cands[0];
  let bestScore = -Infinity;
  for (const m of cands) {
    chess.move({ from: m.from, to: m.to, promotion: m.promotion });
    let sc = -negamax(chess, 1, -Infinity, Infinity, g.white.style, g.black.style);
    // an AI that is ahead avoids drawing; one that is behind welcomes it
    if (chess.isDraw() || chess.isThreefoldRepetition()) sc += sc > 150 ? -400 : sc < -150 ? 250 : -40;
    chess.undo();
    sc += (m.captured ? me.style.bite : 0) + (m.san.includes("+") ? me.style.bite * 0.8 : 0);
    sc += (Math.random() - 0.5) * 2 * me.style.noise;
    if (sc > bestScore) {
      bestScore = sc;
      best = m;
    }
  }
  return best;
}

export function resultOf(g: DemoGame): DemoResult | null {
  const c = g.chess;
  if (c.isCheckmate()) return { kind: "mate", winner: c.turn() === "w" ? "b" : "w" };
  if (c.isStalemate()) return { kind: "draw", why: "stalemate" };
  if (c.isThreefoldRepetition()) return { kind: "draw", why: "repetition" };
  if (c.isInsufficientMaterial()) return { kind: "draw", why: "material" };
  if (c.isDraw()) return { kind: "draw", why: "fifty" };
  if (g.ply >= MAX_PLY) return { kind: "draw", why: "limit" };
  return null;
}

/** plays one move for the side to move; returns it (and the result if the game just ended) */
export function stepDemo(g: DemoGame): { move: Move; over: DemoResult | null } | null {
  if (resultOf(g)) return null;
  const m = chooseMove(g);
  if (!m) return null;
  const played = g.chess.move({ from: m.from, to: m.to, promotion: m.promotion });
  g.ply++;
  return { move: played, over: resultOf(g) };
}
