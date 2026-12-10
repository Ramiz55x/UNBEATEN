// ──────────────────────────────────────────────────────────────
//  Achievements + detailed statistics – saved on THIS device only (localStorage, like the rest of the game).
//  Nothing here touches the rating (ELO) or the match logic: the game just reports every finished match with
//  `recordMatch()`, this file counts it, unlocks achievements and tells the UI which ones are new.
// ──────────────────────────────────────────────────────────────
import { Chess } from "chess.js";
import { useSyncExternalStore } from "react";
import { loadRating, loadStats, storeGet, storeSet } from "./storage";

/** the unbeatable level counts as this rating for "strongest AI beaten" */
export const BOSS_ELO = 3300;

export interface AchData {
  v: 1;
  // results per mode
  aiW: number;
  aiD: number;
  aiL: number;
  onW: number;
  onD: number;
  onL: number;
  // streaks
  onStreak: number;
  onBestStreak: number;
  /** wins + draws in a row (no loss) */
  onUnbeaten: number;
  onBestUnbeaten: number;
  aiStreak: number;
  aiBestStreak: number;
  // AI
  bestAiElo: number;
  beaten: number[];
  bossWins: number;
  // rating
  maxElo: number;
  // records
  fastestMoves: number;
  fastestSec: number;
  longestGame: number;
  flawless: number;
  comeback: number;
  mates: number;
  pure: number;
  // play style
  moves: number;
  captures: number;
  promos: number;
  castles: number;
  whiteWins: number;
  blackWins: number;
  timeoutWins: number;
  resignWins: number;
  // days
  lastDay: string;
  days: number;
  dayStreak: number;
  bestDayStreak: number;
  unlocked: Record<string, number>;
}

export type Cat = "general" | "online" | "elo" | "ai" | "speed" | "skill" | "play";
export const CATS: { id: Cat; ar: string; en: string }[] = [
  { id: "general", ar: "عامة", en: "General" },
  { id: "online", ar: "أونلاين", en: "Online" },
  { id: "elo", ar: "التصنيف", en: "Rating" },
  { id: "ai", ar: "الذكاء الاصطناعي", en: "vs AI" },
  { id: "speed", ar: "السرعة", en: "Speed" },
  { id: "skill", ar: "المهارة", en: "Skill" },
  { id: "play", ar: "أسلوب اللعب", en: "Play style" },
];

export interface AchDef {
  id: string;
  cat: Cat;
  icon: string;
  goal: number;
  val: (d: AchData) => number;
  /** records where a LOWER number is better (fastest win): 0 = not reached yet */
  inverse?: boolean;
  ar: { t: string; d: string };
  en: { t: string; d: string };
}

interface Fam {
  t: string[];
  d: (n: number) => string;
}
const fam = (cat: Cat, icon: string, key: string, goals: number[], ar: Fam, en: Fam, val: (d: AchData) => number, inverse = false): AchDef[] =>
  goals.map((g, i) => ({
    id: `${key}_${g}`,
    cat,
    icon,
    goal: g,
    val,
    inverse,
    ar: { t: ar.t[i], d: ar.d(g) },
    en: { t: en.t[i], d: en.d(g) },
  }));

const totalWins = (d: AchData) => d.aiW + d.onW;
const totalGames = (d: AchData) => d.aiW + d.aiD + d.aiL + d.onW + d.onD + d.onL;
const beatenLevels = (d: AchData) => d.beaten.filter((i) => i >= 1 && i <= 8).length;
const times = (n: number, one: string, many: string) => (n === 1 ? one : many.replace("{n}", String(n)));

export const DEFS: AchDef[] = [
  // ── general ──
  ...fam("general", "🏆", "wins", [1, 10, 50, 100, 250, 500],
    { t: ["أول فوز", "عشرة انتصارات", "خمسون انتصاراً", "المئوي", "صانع الانتصارات", "أسطورة الشطرنج"], d: (n) => (n === 1 ? "افز في أول مباراة لك" : `افز في ${n} مباراة`) },
    { t: ["First win", "Ten wins", "Fifty wins", "The Centurion", "Win maker", "Chess legend"], d: (n) => (n === 1 ? "Win your first game" : `Win ${n} games`) },
    totalWins),
  ...fam("general", "🎮", "games", [10, 50, 200, 1000],
    { t: ["بداية الطريق", "لاعب مواظب", "محارب الرقعة", "ماراثون الشطرنج"], d: (n) => `العب ${n} مباراة` },
    { t: ["Getting started", "Regular", "Board warrior", "Chess marathon"], d: (n) => `Play ${n} games` },
    totalGames),
  ...fam("general", "🤝", "draws", [1, 10, 25],
    { t: ["أول تعادل", "عاشق التعادل", "سيد التوازن"], d: (n) => (n === 1 ? "أنهِ مباراة بالتعادل" : `تعادل في ${n} مباراة`) },
    { t: ["First draw", "Draw lover", "Master of balance"], d: (n) => (n === 1 ? "Finish a game with a draw" : `Draw ${n} games`) },
    (d) => d.aiD + d.onD),

  // ── online ──
  ...fam("online", "🌐", "onwins", [1, 10, 25, 50, 100, 250],
    { t: ["أول انتصار أونلاين", "لاعب الشبكة", "منافس صاعد", "فارس الأونلاين", "بطل الأونلاين", "سيد الأونلاين"], d: (n) => (n === 1 ? "افز في أول مباراة أونلاين" : `افز في ${n} مباراة أونلاين`) },
    { t: ["First online win", "Network player", "Rising rival", "Online knight", "Online champion", "Online master"], d: (n) => (n === 1 ? "Win your first online game" : `Win ${n} online games`) },
    (d) => d.onW),
  ...fam("online", "🔥", "onstreak", [3, 5, 10, 15, 25],
    { t: ["ثلاثية متتالية", "خماسية متتالية", "عشرة بلا خسارة", "لا يمكن إيقافه", "سلسلة أسطورية"], d: (n) => `افز ${n} مباريات متتالية أونلاين دون أي خسارة` },
    { t: ["Hat-trick", "Five in a row", "Ten without a loss", "Unstoppable", "Legendary streak"], d: (n) => `Win ${n} online games in a row without a loss` },
    (d) => d.onBestStreak),
  ...fam("online", "⏱️", "ontimeout", [1, 10],
    { t: ["سبق الساعة", "سيد الوقت"], d: (n) => times(n, "افز بنفاد وقت خصمك أونلاين", "افز بنفاد وقت خصمك {n} مرات") },
    { t: ["Beat the clock", "Master of time"], d: (n) => times(n, "Win when your opponent runs out of time", `Win on time ${n} times`) },
    (d) => d.timeoutWins),
  ...fam("online", "🏳️", "onresign", [1, 10],
    { t: ["أجبرته على الاستسلام", "هيبة اللاعب"], d: (n) => times(n, "يستسلم خصمك أمامك أونلاين", "يستسلم خصمك أمامك في {n} مباراة") },
    { t: ["Forced to resign", "Intimidating"], d: (n) => times(n, "Make an online opponent resign", `Make opponents resign in ${n} games`) },
    (d) => d.resignWins),
  ...fam("online", "📡", "ongames", [10, 50, 200],
    { t: ["جاهز للتحدي", "مواظب أونلاين", "من سكان الشبكة"], d: (n) => `العب ${n} مباراة أونلاين` },
    { t: ["Ready to compete", "Online regular", "Network resident"], d: (n) => `Play ${n} online games` },
    (d) => d.onW + d.onD + d.onL),

  // ── rating ──
  ...fam("elo", "📈", "elo", [100, 250, 500, 800, 1200, 1600, 2000],
    { t: ["انطلاقة", "صاعد", "لاعب واعد", "مستوى متوسط", "لاعب قوي", "نخبة", "أستاذ"], d: (n) => `صل إلى تصنيف ${n} ELO في اللعب أونلاين` },
    { t: ["Take-off", "Climber", "Promising", "Intermediate", "Strong player", "Elite", "Master"], d: (n) => `Reach a rating of ${n} ELO online` },
    (d) => d.maxElo),

  // ── vs AI ──
  ...fam("ai", "🤖", "aielo", [1000, 1500, 2000, 2500, 3000, 3190],
    { t: ["هازم المبتدئين", "هازم الهواة", "قاهر النوادي", "قاهر الخبراء", "كابوس المحركات", "قمة الذكاء"], d: (n) => `اهزم ذكاءً اصطناعياً بقوة ${n} ELO أو أكثر` },
    { t: ["Beginner slayer", "Amateur slayer", "Club crusher", "Expert crusher", "Engine nightmare", "Peak of AI"], d: (n) => `Beat an AI rated ${n} ELO or higher` },
    (d) => d.bestAiElo),
  ...fam("ai", "💀", "boss", [1, 3],
    { t: ["هازم UNBEATEN", "قاهر الوحش"], d: (n) => times(n, "اهزم المستوى الأخير UNBEATEN", "اهزم UNBEATEN {n} مرات") },
    { t: ["UNBEATEN beaten", "Beast slayer"], d: (n) => times(n, "Beat the final level, UNBEATEN", `Beat UNBEATEN ${n} times`) },
    (d) => d.bossWins),
  ...fam("ai", "🪜", "levels", [4, 8],
    { t: ["نصف الطريق", "فاتح المستويات"], d: (n) => `اهزم ${n} مستويات مختلفة من الذكاء الاصطناعي` },
    { t: ["Halfway there", "Level conqueror"], d: (n) => `Beat ${n} different AI levels` },
    beatenLevels),
  ...fam("ai", "⚡", "aistreak", [3, 5, 10],
    { t: ["ثلاثية على الآلة", "خماسية على الآلة", "عشرية على الآلة"], d: (n) => `اهزم الذكاء الاصطناعي ${n} مرات متتالية` },
    { t: ["Machine hat-trick", "Machine five", "Machine ten"], d: (n) => `Beat the AI ${n} times in a row` },
    (d) => d.aiBestStreak),

  // ── speed ──
  ...fam("speed", "💨", "fastmoves", [30, 20, 12, 8],
    { t: ["هجوم سريع", "هجوم خاطف", "ضربة سريعة", "ضربة البرق"], d: (n) => `افز بكش مات خلال ${n} نقلة أو أقل` },
    { t: ["Quick attack", "Blitz attack", "Fast strike", "Lightning strike"], d: (n) => `Win by checkmate in ${n} moves or fewer` },
    (d) => d.fastestMoves, true),
  ...fam("speed", "⏲️", "fastsec", [180, 90, 45],
    { t: ["أقل من ٣ دقائق", "دقيقة ونصف", "أقل من ٤٥ ثانية"], d: (n) => `افز بكش مات في أقل من ${n} ثانية` },
    { t: ["Under 3 minutes", "Minute and a half", "Under 45 seconds"], d: (n) => `Win by checkmate in under ${n} seconds` },
    (d) => d.fastestSec, true),

  // ── skill ──
  ...fam("skill", "🛡️", "flawless", [1, 5, 25, 100],
    { t: ["دفاع محكم", "جدار لا يُخترق", "حارس الرقعة", "درع لا ينكسر"], d: (n) => `افز في ${n === 1 ? "مباراة" : n + " مباراة"} دون أن تخسر أي قطعة` },
    { t: ["Tight defence", "Impenetrable wall", "Board guardian", "Unbreakable shield"], d: (n) => `Win ${n === 1 ? "a game" : n + " games"} without losing a single piece` },
    (d) => d.flawless),
  ...fam("skill", "🔄", "comeback", [1, 5, 15],
    { t: ["عودة مذهلة", "سيد العودة", "لا أستسلم أبداً"], d: (n) => times(n, "افز بعد أن كنت متأخراً بما يعادل 5 نقاط من القطع أو أكثر", "حقق عودة مذهلة في {n} مباريات") },
    { t: ["Amazing comeback", "Master of comebacks", "Never give up"], d: (n) => times(n, "Win after being 5+ points of material down", `Pull off ${n} big comebacks`) },
    (d) => d.comeback),
  ...fam("skill", "♚", "mates", [1, 10, 50, 200],
    { t: ["كش مات!", "منهي المباريات", "قاتل الملوك", "سيد الكش مات"], d: (n) => (n === 1 ? "أنهِ مباراة بكش مات" : `أنهِ ${n} مباراة بكش مات`) },
    { t: ["Checkmate!", "Game finisher", "King slayer", "Master of mate"], d: (n) => (n === 1 ? "Win a game by checkmate" : `Win ${n} games by checkmate`) },
    (d) => d.mates),
  ...fam("skill", "🧠", "pure", [1, 10, 50],
    { t: ["عقل بلا مساعدة", "مفكّر حر", "عبقري الرقعة"], d: (n) => `اهزم الذكاء الاصطناعي ${n === 1 ? "مرة" : n + " مرات"} دون تلميح أو تراجع` },
    { t: ["Unaided mind", "Free thinker", "Board genius"], d: (n) => `Beat the AI ${n === 1 ? "once" : n + " times"} without hints or undo` },
    (d) => d.pure),

  // ── play style ──
  ...fam("play", "♛", "promos", [1, 10, 50],
    { t: ["بيدق ملكاً", "صانع الملكات", "مصنع الملكات"], d: (n) => `رقِّ ${n === 1 ? "بيدقاً" : n + " بيادق"}` },
    { t: ["Pawn to queen", "Queen maker", "Queen factory"], d: (n) => `Promote ${n === 1 ? "a pawn" : n + " pawns"}` },
    (d) => d.promos),
  ...fam("play", "🏰", "castles", [1, 10, 50],
    { t: ["تبييت آمن", "ملك في أمان", "حارس القلعة"], d: (n) => (n === 1 ? "نفّذ التبييت لأول مرة" : `نفّذ التبييت ${n} مرة`) },
    { t: ["Safe castle", "King safe", "Castle keeper"], d: (n) => (n === 1 ? "Castle for the first time" : `Castle ${n} times`) },
    (d) => d.castles),
  ...fam("play", "⚔️", "captures", [50, 250, 1000, 5000],
    { t: ["صياد القطع", "آكل القطع", "قاهر الجيوش", "جيش وحدي"], d: (n) => `استولِ على ${n} قطعة من خصومك` },
    { t: ["Piece hunter", "Piece eater", "Army crusher", "One-man army"], d: (n) => `Capture ${n} enemy pieces` },
    (d) => d.captures),
  ...fam("play", "⏳", "long", [40, 60, 100],
    { t: ["مباراة طويلة", "ماراثون", "مباراة لا تنتهي"], d: (n) => `العب مباراة تصل إلى ${n} نقلة` },
    { t: ["Long game", "Marathon", "Never-ending game"], d: (n) => `Play a game that lasts ${n} moves` },
    (d) => d.longestGame),
  ...fam("play", "⚫", "blackwins", [1, 10, 50],
    { t: ["فوز بالأسود", "سيد الأسود", "ظل الرقعة"], d: (n) => `افز بالقطع السوداء ${n === 1 ? "مرة" : n + " مرات"}` },
    { t: ["Win as black", "Master of black", "Shadow of the board"], d: (n) => `Win with the black pieces ${n === 1 ? "once" : n + " times"}` },
    (d) => d.blackWins),
  ...fam("play", "⚪", "whitewins", [10, 50],
    { t: ["بداية موفقة", "سيد الأبيض"], d: (n) => `افز بالقطع البيضاء ${n} مرات` },
    { t: ["Good start", "Master of white"], d: (n) => `Win with the white pieces ${n} times` },
    (d) => d.whiteWins),
  ...fam("play", "📅", "daystreak", [2, 3, 7, 14, 30],
    { t: ["يومان متتاليان", "ثلاثة أيام", "أسبوع كامل", "أسبوعان", "شهر من الشطرنج"], d: (n) => `العب ${n} أيام متتالية` },
    { t: ["Two days in a row", "Three days", "A full week", "Two weeks", "A month of chess"], d: (n) => `Play ${n} days in a row` },
    (d) => d.bestDayStreak),
  ...fam("play", "🗓️", "days", [5, 20, 60],
    { t: ["ضيف دائم", "عاشق الشطرنج", "من سكان الرقعة"], d: (n) => `العب في ${n} أيام مختلفة` },
    { t: ["Frequent guest", "Chess lover", "Board resident"], d: (n) => `Play on ${n} different days` },
    (d) => d.days),
];

export const isDone = (def: AchDef, d: AchData): boolean => {
  const v = def.val(d);
  return def.inverse ? v > 0 && v <= def.goal : v >= def.goal;
};

// ── storage ──────────────────────────────────────────────────
const KEY = "unbeaten.ach";
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);

const sanitize = (raw: Partial<AchData> | null): AchData => {
  const r = (raw ?? {}) as Record<string, unknown>;
  const unlocked: Record<string, number> = {};
  if (r.unlocked && typeof r.unlocked === "object") {
    for (const [k, v] of Object.entries(r.unlocked as Record<string, unknown>)) if (typeof v === "number" && DEFS.some((x) => x.id === k)) unlocked[k] = v;
  }
  return {
    v: 1,
    aiW: num(r.aiW), aiD: num(r.aiD), aiL: num(r.aiL),
    onW: num(r.onW), onD: num(r.onD), onL: num(r.onL),
    onStreak: num(r.onStreak), onBestStreak: num(r.onBestStreak),
    onUnbeaten: num(r.onUnbeaten), onBestUnbeaten: num(r.onBestUnbeaten),
    aiStreak: num(r.aiStreak), aiBestStreak: num(r.aiBestStreak),
    bestAiElo: num(r.bestAiElo),
    beaten: Array.isArray(r.beaten) ? (r.beaten as unknown[]).filter((x): x is number => typeof x === "number" && x >= 1 && x <= 9) : [],
    bossWins: num(r.bossWins),
    maxElo: num(r.maxElo),
    fastestMoves: num(r.fastestMoves), fastestSec: num(r.fastestSec),
    longestGame: num(r.longestGame),
    flawless: num(r.flawless), comeback: num(r.comeback), mates: num(r.mates), pure: num(r.pure),
    moves: num(r.moves), captures: num(r.captures), promos: num(r.promos), castles: num(r.castles),
    whiteWins: num(r.whiteWins), blackWins: num(r.blackWins),
    timeoutWins: num(r.timeoutWins), resignWins: num(r.resignWins),
    lastDay: typeof r.lastDay === "string" ? r.lastDay : "",
    days: num(r.days), dayStreak: num(r.dayStreak), bestDayStreak: num(r.bestDayStreak),
    unlocked,
  };
};

/** first launch of this feature: start from what the game already knew (per-level record + online rating) */
const seed = (): AchData => {
  const d = sanitize(null);
  const stats = loadStats();
  for (const [id, s] of Object.entries(stats)) {
    d.aiW += num(s.w);
    d.aiD += num(s.d);
    d.aiL += num(s.l);
    const lv = Number(id);
    if (num(s.w) > 0 && lv >= 1 && lv <= 9) {
      if (!d.beaten.includes(lv)) d.beaten.push(lv);
      const elo = lv === 9 ? BOSS_ELO : LEVEL_ELO[lv];
      if (elo && elo > d.bestAiElo) d.bestAiElo = elo;
      if (lv === 9) d.bossWins = Math.max(d.bossWins, num(s.w));
    }
  }
  const r = loadRating();
  d.onW = r.w;
  d.onD = r.d;
  d.onL = r.l;
  d.maxElo = r.elo;
  return d;
};
/** elo of preset levels 1-8 (kept here so this file does not depend on the engine) */
const LEVEL_ELO: Record<number, number> = { 1: 600, 2: 1000, 3: 1350, 4: 1700, 5: 2100, 6: 2500, 7: 2900, 8: 3190 };

const unlockAll = (d: AchData, at: number): AchDef[] => {
  const fresh: AchDef[] = [];
  for (const def of DEFS) {
    if (d.unlocked[def.id]) continue;
    if (isDone(def, d)) {
      d.unlocked[def.id] = at;
      fresh.push(def);
    }
  }
  return fresh;
};

function load(): AchData {
  const stored = storeGet<Partial<AchData> | null>(KEY, null);
  if (stored) return sanitize(stored);
  const d = seed();
  unlockAll(d, Date.now()); // achievements already earned by the old record are unlocked silently
  storeSet(KEY, d);
  return d;
}

let current: AchData = load();
const listeners = new Set<() => void>();
const unlockListeners = new Set<(defs: AchDef[]) => void>();

const commit = (d: AchData) => {
  const fresh = unlockAll(d, Date.now());
  current = d;
  storeSet(KEY, d);
  listeners.forEach((l) => l());
  if (fresh.length) unlockListeners.forEach((l) => l(fresh));
  return fresh;
};

export const getAch = (): AchData => current;
export const useAch = (): AchData =>
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    () => current,
  );
/** the toast listens here: called with the achievements that were just unlocked */
export const onUnlock = (cb: (defs: AchDef[]) => void): (() => void) => {
  unlockListeners.add(cb);
  return () => {
    unlockListeners.delete(cb);
  };
};

// ── analysing a finished game ────────────────────────────────
const PIECE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

interface Analysis {
  plies: number;
  myMoves: number;
  captures: number;
  lost: number;
  promos: number;
  castles: number;
  /** the worst material balance (from my side) that the game reached */
  minDiff: number;
}
function analyze(pgn: string, me: "w" | "b"): Analysis {
  const a: Analysis = { plies: 0, myMoves: 0, captures: 0, lost: 0, promos: 0, castles: 0, minDiff: 0 };
  try {
    const c = new Chess();
    c.loadPgn(pgn);
    let diff = 0;
    for (const m of c.history({ verbose: true })) {
      a.plies++;
      const mine = m.color === me;
      if (mine) a.myMoves++;
      if (m.captured) {
        const v = PIECE[m.captured] ?? 0;
        if (mine) {
          a.captures++;
          diff += v;
        } else {
          a.lost++;
          diff -= v;
        }
      }
      if (m.promotion) {
        const v = (PIECE[m.promotion] ?? 1) - 1;
        if (mine) {
          a.promos++;
          diff += v;
        } else diff -= v;
      }
      if (mine && (m.flags.includes("k") || m.flags.includes("q"))) a.castles++;
      if (diff < a.minDiff) a.minDiff = diff;
    }
  } catch {
    /* unreadable PGN: the match still counts, only the detailed numbers are skipped */
  }
  return a;
}

const dayKey = (dt: Date) => `${dt.getFullYear()}-${dt.getMonth() + 1}-${dt.getDate()}`;
/** consecutive-days streak that is still alive today (played today or yesterday) */
export const liveDayStreak = (d: AchData): number => {
  const now = new Date();
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  return d.lastDay === dayKey(now) || d.lastDay === dayKey(y) ? d.dayStreak : 0;
};

export interface MatchInfo {
  mode: "ai" | "online";
  result: "w" | "d" | "l";
  reason: string;
  color: "w" | "b";
  /** the whole game – used to count captures, promotions, lost pieces, comebacks… */
  pgn: string;
  /** AI strength (ELO); null = unlimited */
  aiElo?: number | null;
  /** preset level 1-9 (not for custom-ELO games) */
  levelId?: number;
  boss?: boolean;
  seconds?: number;
  /** no hint and no undo were used */
  pure?: boolean;
}

/** Counts a finished match. Returns the achievements that were unlocked by it. */
export function recordMatch(m: MatchInfo): AchDef[] {
  const d: AchData = { ...current, beaten: [...current.beaten], unlocked: { ...current.unlocked } };
  const a = analyze(m.pgn, m.color);
  const win = m.result === "w";
  const draw = m.result === "d";

  d.moves += a.myMoves;
  d.captures += a.captures;
  d.promos += a.promos;
  d.castles += a.castles;
  d.longestGame = Math.max(d.longestGame, Math.ceil(a.plies / 2));

  if (m.mode === "ai") {
    if (win) {
      d.aiW++;
      d.aiStreak++;
      d.aiBestStreak = Math.max(d.aiBestStreak, d.aiStreak);
      const elo = m.boss ? BOSS_ELO : (m.aiElo ?? BOSS_ELO);
      d.bestAiElo = Math.max(d.bestAiElo, elo);
      if (m.levelId && m.levelId >= 1 && m.levelId <= 9 && !d.beaten.includes(m.levelId)) d.beaten.push(m.levelId);
      if (m.boss) d.bossWins++;
      if (m.pure) d.pure++;
    } else {
      if (draw) d.aiD++;
      else d.aiL++;
      d.aiStreak = 0;
    }
  } else {
    if (win) {
      d.onW++;
      d.onStreak++;
      d.onUnbeaten++;
      if (m.reason === "opponentTimeout") d.timeoutWins++;
      if (m.reason === "opponentResigned") d.resignWins++;
    } else if (draw) {
      d.onD++;
      d.onStreak = 0;
      d.onUnbeaten++;
    } else {
      d.onL++;
      d.onStreak = 0;
      d.onUnbeaten = 0;
    }
    d.onBestStreak = Math.max(d.onBestStreak, d.onStreak);
    d.onBestUnbeaten = Math.max(d.onBestUnbeaten, d.onUnbeaten);
  }

  if (win) {
    if (m.color === "w") d.whiteWins++;
    else d.blackWins++;
    if (a.lost === 0 && (m.reason === "checkmate" || a.myMoves >= 10)) d.flawless++;
    if (a.minDiff <= -5) d.comeback++;
    if (m.reason === "checkmate") {
      d.mates++;
      if (a.myMoves > 0 && (!d.fastestMoves || a.myMoves < d.fastestMoves)) d.fastestMoves = a.myMoves;
      if (m.seconds !== undefined && m.seconds > 0) {
        const s = Math.max(1, Math.round(m.seconds));
        if (!d.fastestSec || s < d.fastestSec) d.fastestSec = s;
      }
    }
  }

  // days played
  const now = new Date();
  const today = dayKey(now);
  if (d.lastDay !== today) {
    const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    d.dayStreak = d.lastDay === dayKey(y) ? d.dayStreak + 1 : 1;
    d.bestDayStreak = Math.max(d.bestDayStreak, d.dayStreak);
    d.days++;
    d.lastDay = today;
  }

  d.maxElo = Math.max(d.maxElo, loadRating().elo);
  return commit(d);
}

/** an online match was abandoned (app closed in the middle): it is a loss, the win streak is gone */
export function recordAbandon(): void {
  const d: AchData = { ...current, beaten: [...current.beaten], unlocked: { ...current.unlocked } };
  d.onL++;
  d.onStreak = 0;
  d.onUnbeaten = 0;
  commit(d);
}
