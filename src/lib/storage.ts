export type Side = "w" | "b";
export type BoardTheme = "wood" | "emerald" | "midnight" | "marble";

export interface Settings {
  level: number;
  /** ELO chosen with the slider in "Play vs AI" */
  aiElo: number;
  side: Side | "random";
  sound: boolean;
  theme: BoardTheme;
}

export interface SavedGame {
  pgn: string;
  fen: string;
  level: number;
  /** only for custom-ELO (AI slider) games */
  elo?: number;
  playerColor: Side;
  resigned?: boolean;
}

/** the last finished game – kept so it can be reviewed from the menu */
export interface FinishedGame {
  pgn: string;
  level: number;
  elo?: number;
  playerColor: Side;
  result: "w" | "d" | "l";
  reason: string;
  at: number;
}

export type Stats = Record<string, { w: number; d: number; l: number }>;

export const BOARD_THEMES: Record<BoardTheme, { light: string; dark: string; name: { ar: string; en: string } }> = {
  midnight: { light: "#dde6ee", dark: "#6b8aa3", name: { ar: "أزرق هادئ", en: "Calm blue" } },
  emerald: { light: "#e4ebd9", dark: "#729079", name: { ar: "أخضر هادئ", en: "Soft sage" } },
  wood: { light: "#eee3d1", dark: "#a99077", name: { ar: "رملي", en: "Sand" } },
  marble: { light: "#dfe2e8", dark: "#78818f", name: { ar: "رمادي", en: "Graphite" } },
};

const get = <T,>(k: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
/** true while an account deletion is in progress: nothing may be written back after the wipe */
let storageLocked = false;
export const lockStorage = () => {
  storageLocked = true;
};
const set = (k: string, v: unknown) => {
  if (storageLocked) return;
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* storage full / disabled */
  }
};
export const storeGet = get;
export const storeSet = set;

const DEFAULTS: Settings = { level: 3, aiElo: 1500, side: "w", sound: true, theme: "midnight" };

export const loadSettings = (): Settings => {
  const s = { ...DEFAULTS, ...get<Partial<Settings>>("unbeaten.settings", {}) };
  if (!(s.theme in BOARD_THEMES)) s.theme = DEFAULTS.theme;
  if (typeof s.aiElo !== "number" || !Number.isFinite(s.aiElo)) s.aiElo = DEFAULTS.aiElo;
  return s;
};
export const saveSettings = (s: Settings) => set("unbeaten.settings", s);

export const loadGame = (): SavedGame | null => get<SavedGame | null>("unbeaten.game", null);
export const saveGame = (g: SavedGame | null) => {
  try {
    if (g) set("unbeaten.game", g);
    else localStorage.removeItem("unbeaten.game");
  } catch {
    /* ignore */
  }
};

export const loadLast = (): FinishedGame | null => get<FinishedGame | null>("unbeaten.last", null);
export const saveLast = (g: FinishedGame) => set("unbeaten.last", g);

export const loadStats = (): Stats => get("unbeaten.stats", {});
export const recordResult = (level: number, r: "w" | "d" | "l"): Stats => {
  const s = loadStats();
  const cur = s[level] ?? { w: 0, d: 0, l: 0 };
  cur[r] += 1;
  s[level] = cur;
  set("unbeaten.stats", s);
  return s;
};

// ── rating (ELO) of this phone ────────────────────────────────
// Same system as chess in the world (FIDE): expected score from the rating gap, K = 40 for the first 30 games,
// 20 after that. Only matches found with "random player" count. The rating is saved on this device only.
export interface Rating {
  elo: number;
  games: number;
  w: number;
  d: number;
  l: number;
}
export const START_ELO = 50;
export const MIN_ELO = 0;
const RATING_KEY = "unbeaten.rating";

export const loadRating = (): Rating => {
  const r = get<Partial<Rating>>(RATING_KEY, {});
  const num = (v: unknown, f: number) => (typeof v === "number" && Number.isFinite(v) ? v : f);
  return { elo: Math.max(MIN_ELO, Math.round(num(r.elo, START_ELO))), games: num(r.games, 0), w: num(r.w, 0), d: num(r.d, 0), l: num(r.l, 0) };
};

export const eloChange = (mine: number, opp: number, result: "w" | "d" | "l", games: number): number => {
  const expected = 1 / (1 + Math.pow(10, (opp - mine) / 400));
  const score = result === "w" ? 1 : result === "d" ? 0.5 : 0;
  const k = games < 30 ? 40 : 20;
  return Math.round(k * (score - expected));
};

/** applies one rated result and saves it. Returns the new rating and the change. */
export const applyRated = (oppElo: number, result: "w" | "d" | "l"): { rating: Rating; delta: number } => {
  const cur = loadRating();
  let delta = eloChange(cur.elo, oppElo, result, cur.games);
  const elo = Math.max(MIN_ELO, cur.elo + delta);
  delta = elo - cur.elo;
  const rating: Rating = { ...cur, elo, games: cur.games + 1, [result]: cur[result] + 1 };
  set(RATING_KEY, rating);
  return { rating, delta };
};

/**
 * A rated match that has started but not finished. If the app is closed / killed in the middle (to dodge a loss)
 * it is settled as a loss the next time the app opens.
 */
const PENDING_KEY = "unbeaten.ratedPending";
export interface PendingRated {
  oppElo: number;
  /** at least 2 moves were played → the game counts */
  counted: boolean;
}
export const loadPending = (): PendingRated | null => get<PendingRated | null>(PENDING_KEY, null);
export const savePending = (p: PendingRated | null) => {
  try {
    if (p) set(PENDING_KEY, p);
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    /* ignore */
  }
};
export const settlePending = (): Rating => {
  const p = loadPending();
  savePending(null);
  if (p && p.counted) applyRated(p.oppElo, "l");
  return loadRating();
};
