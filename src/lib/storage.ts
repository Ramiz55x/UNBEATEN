export type Side = "w" | "b";

export interface Settings {
  level: number;
  side: Side | "random";
  sound: boolean;
}

export interface SavedGame {
  pgn: string;
  fen: string;
  level: number;
  playerColor: Side;
  resigned?: boolean;
}

export type Stats = Record<string, { w: number; d: number; l: number }>;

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

export const loadSettings = (): Settings => get("unbeaten.settings", { level: 3, side: "w", sound: true });
export const saveSettings = (s: Settings) => set("unbeaten.settings", s);

export const loadGame = (): SavedGame | null => get<SavedGame | null>("unbeaten.game", null);
export const saveGame = (g: SavedGame | null) => {
  if (g) set("unbeaten.game", g);
  else localStorage.removeItem("unbeaten.game");
};

export const loadStats = (): Stats => get("unbeaten.stats", {});
export const recordResult = (level: number, r: "w" | "d" | "l"): Stats => {
  const s = loadStats();
  const cur = s[level] ?? { w: 0, d: 0, l: 0 };
  cur[r] += 1;
  s[level] = cur;
  set("unbeaten.stats", s);
  return s;
};
