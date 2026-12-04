export type Side = "w" | "b";
export type BoardTheme = "wood" | "emerald" | "midnight" | "marble";

export interface Settings {
  level: number;
  side: Side | "random";
  sound: boolean;
  theme: BoardTheme;
}

export interface SavedGame {
  pgn: string;
  fen: string;
  level: number;
  playerColor: Side;
  resigned?: boolean;
}

/** the last finished game – kept so it can be reviewed from the menu */
export interface FinishedGame {
  pgn: string;
  level: number;
  playerColor: Side;
  result: "w" | "d" | "l";
  reason: string;
  at: number;
}

export type Stats = Record<string, { w: number; d: number; l: number }>;

export const BOARD_THEMES: Record<BoardTheme, { light: string; dark: string; name: { ar: string; en: string } }> = {
  wood: { light: "#ecd7b0", dark: "#a47448", name: { ar: "خشبي", en: "Walnut" } },
  emerald: { light: "#e6ecd2", dark: "#4a8664", name: { ar: "زمردي", en: "Emerald" } },
  midnight: { light: "#a9b8cc", dark: "#3d516b", name: { ar: "ليلي", en: "Midnight" } },
  marble: { light: "#e6e8ee", dark: "#7a8498", name: { ar: "رخامي", en: "Marble" } },
};

const get = <T,>(k: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
const set = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* storage full / disabled */
  }
};

const DEFAULTS: Settings = { level: 3, side: "w", sound: true, theme: "wood" };

export const loadSettings = (): Settings => {
  const s = { ...DEFAULTS, ...get<Partial<Settings>>("unbeaten.settings", {}) };
  if (!(s.theme in BOARD_THEMES)) s.theme = DEFAULTS.theme;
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
