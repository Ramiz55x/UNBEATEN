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
const set = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* storage full / disabled */
  }
};

const DEFAULTS: Settings = { level: 3, side: "w", sound: true, theme: "midnight" };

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
