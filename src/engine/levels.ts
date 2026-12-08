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
  /** chance (0 – 1) that the AI plays a random legal move instead of the engine's choice (only for the weakest ELOs) */
  blunder?: number;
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

// ──────────────────────────────────────────────────────────────
//  "Play vs AI" – a custom opponent whose strength is chosen with a slider
// ──────────────────────────────────────────────────────────────
export const AI_MIN_ELO = 400;
export const AI_MAX_ELO = 3200; // the very end of the slider = full strength, no limiter
export const AI_STEP = 50;
export const AI_DEFAULT_ELO = 1500;
/** id used for custom-ELO games (saved games / stats store the number, the ELO is stored next to it) */
export const CUSTOM_LEVEL_ID = 100;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const clampElo = (elo: number): number => {
  const n = Number.isFinite(elo) ? elo : AI_DEFAULT_ELO;
  return clamp(Math.round(n / AI_STEP) * AI_STEP, AI_MIN_ELO, AI_MAX_ELO);
};

/**
 * Builds an engine level for any ELO between AI_MIN_ELO and AI_MAX_ELO.
 *  ≥ 1350  : Stockfish's own Elo limiter (UCI_Elo 1350 – 3190), think time grows with the rating
 *  < 1350  : Skill Level + a shallow depth cap (+ random slips under 600) – weaker than the limiter can go
 *  = 3200  : no limiter at all
 */
export function customLevel(rawElo: number): Level {
  const elo = clampElo(rawElo);
  const base = { id: CUSTOM_LEVEL_ID, key: "lvCustom", elo } as const;
  if (elo >= AI_MAX_ELO) {
    return { ...base, elo: AI_MAX_ELO, limitStrength: false, skill: 20, movetime: 3000, hash: 64 };
  }
  if (elo >= 1350) {
    const movetime = Math.round(300 + ((elo - 1350) / (3190 - 1350)) * 2700);
    return { ...base, limitStrength: true, uciElo: Math.min(elo, 3190), skill: 20, movetime, hash: elo >= 2100 ? 64 : 32 };
  }
  const skill = clamp(Math.round((elo - 600) / 100), 0, 7);
  const depth = elo < 800 ? 1 : elo < 1150 ? 2 : 3;
  const blunder = elo < 600 ? Math.round(((600 - elo) / 200) * 30) / 100 : 0; // 400 → 30 %, 500 → 15 %
  return { ...base, limitStrength: false, skill, depth, movetime: Math.round(100 + (elo - AI_MIN_ELO) * 0.3), hash: 16, blunder };
}

/** Turns a stored level id (+ ELO for custom games) back into a Level. */
export function levelFor(id: number | undefined, elo?: number): Level {
  if (id === CUSTOM_LEVEL_ID) return customLevel(elo ?? AI_DEFAULT_ELO);
  return LEVELS.find((l) => l.id === id) ?? LEVELS[2];
}

/** Short name of the strength band, shown under the slider */
export function eloTier(elo: number): "lv1" | "lv2" | "lv3" | "lv4" | "lv5" | "lv6" | "lv7" | "lv8" {
  if (elo < 800) return "lv1";
  if (elo < 1200) return "lv2";
  if (elo < 1550) return "lv3";
  if (elo < 1900) return "lv4";
  if (elo < 2300) return "lv5";
  if (elo < 2700) return "lv6";
  if (elo < 3050) return "lv7";
  return "lv8";
}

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
