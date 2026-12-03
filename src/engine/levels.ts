// ──────────────────────────────────────────────────────────────
//  UNBEATEN – difficulty ladder
//  Tune the engine here. Every level maps to Stockfish UCI options.
// ──────────────────────────────────────────────────────────────
export interface Level {
  id: number;
  key: string; // i18n key
  elo: number | null; // displayed rating (null = unlimited)
  /** Use Stockfish's built-in Elo limiter */
  limitStrength: boolean;
  uciElo?: number; // 1320 – 3190
  skill: number; // 0 – 20
  depth?: number; // optional hard depth cap
  movetime: number; // ms per move
  hash: number; // MB
  unbeatable?: boolean;
}

export const LEVELS: Level[] = [
  { id: 1, key: "lv1", elo: 600, limitStrength: false, skill: 0, depth: 1, movetime: 80, hash: 16 },
  { id: 2, key: "lv2", elo: 1000, limitStrength: false, skill: 4, depth: 2, movetime: 120, hash: 16 },
  { id: 3, key: "lv3", elo: 1350, limitStrength: true, uciElo: 1350, skill: 20, movetime: 300, hash: 32 },
  { id: 4, key: "lv4", elo: 1700, limitStrength: true, uciElo: 1700, skill: 20, movetime: 500, hash: 32 },
  { id: 5, key: "lv5", elo: 2100, limitStrength: true, uciElo: 2100, skill: 20, movetime: 800, hash: 64 },
  { id: 6, key: "lv6", elo: 2500, limitStrength: true, uciElo: 2500, skill: 20, movetime: 1200, hash: 64 },
  { id: 7, key: "lv7", elo: 2900, limitStrength: true, uciElo: 2900, skill: 20, movetime: 2000, hash: 64 },
  { id: 8, key: "lv8", elo: 3190, limitStrength: true, uciElo: 3190, skill: 20, movetime: 3000, hash: 64 },
  // The final boss: no limiter, full skill, long think time, big hash.
  { id: 9, key: "lv9", elo: null, limitStrength: false, skill: 20, movetime: 7000, hash: 128, unbeatable: true },
];

export const UNBEATEN_LEVEL = LEVELS[LEVELS.length - 1];

/** Used for hints & analysis – always full strength, short. */
export const HINT_LEVEL: Level = {
  id: 0,
  key: "hint",
  elo: null,
  limitStrength: false,
  skill: 20,
  movetime: 1200,
  hash: 64,
};
