import { useEffect, useMemo, useState } from "react";
import type { Lang, TKey } from "../lib/i18n";
import { sfx } from "../lib/sound";
import { loadStats, type Rating } from "../lib/storage";
import { BOSS_ELO, CATS, DEFS, isDone, liveDayStreak, onUnlock, useAch, type AchData, type AchDef } from "../lib/achievements";

interface Props {
  t: (k: TKey) => string;
  lang: Lang;
  rating: Rating;
}

type Sub = "stats" | "list";
type Filter = "all" | "done" | "todo";

const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");
const dash = (n: number) => (n > 0 ? String(n) : "—");
const fmtSec = (n: number) => (n <= 0 ? "—" : n < 60 ? `${n}s` : `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`);
const fmtElo = (n: number) => (n <= 0 ? "—" : n >= BOSS_ELO ? "UNBEATEN" : String(n));

// ── tab body: two buttons (stats / achievements) ─────────────
export function AchievementsTab({ t, lang, rating }: Props) {
  const ar = lang === "ar";
  const [sub, setSub] = useState<Sub>("list");
  const d = useAch();

  const done = DEFS.filter((x) => d.unlocked[x.id]).length;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2">
        {(["stats", "list"] as const).map((k) => (
          <button key={k} onClick={() => (sfx.click(), setSub(k))} aria-pressed={sub === k} className={`ctl-btn !py-2.5 text-[13px] ${sub === k ? "ctl-btn-accent" : ""}`}>
            {k === "stats" ? (ar ? "📊 الإحصائيات" : "📊 Statistics") : `🏅 ${ar ? "الإنجازات" : "Achievements"} (${done})`}
          </button>
        ))}
      </div>

      {sub === "stats" ? <StatsPane t={t} ar={ar} d={d} rating={rating} /> : <ListPane ar={ar} d={d} done={done} />}
    </div>
  );
}

// ── statistics ───────────────────────────────────────────────
function Tile({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 px-2 py-2.5 text-center">
      <div className="text-[9.5px] font-bold uppercase leading-tight tracking-wider text-slate-400">{label}</div>
      <div className="mt-1 text-lg font-black leading-tight text-white" dir="ltr">
        {value}
      </div>
      {sub && (
        <div className="mt-0.5 text-[10px] text-slate-400" dir="ltr">
          {sub}
        </div>
      )}
    </div>
  );
}

function StatsPane({ t, ar, d, rating }: { t: (k: TKey) => string; ar: boolean; d: AchData; rating: Rating }) {
  const L = (a: string, e: string) => (ar ? a : e);
  const aiG = d.aiW + d.aiD + d.aiL;
  const onG = d.onW + d.onD + d.onL;
  const wins = d.aiW + d.onW;
  const games = aiG + onG;
  const perLevel = useMemo(() => loadStats(), [d]);
  const levelRows = Object.entries(perLevel)
    .map(([id, s]) => ({ id: Number(id), ...s }))
    .filter((r) => r.w + r.d + r.l > 0)
    .sort((a, b) => a.id - b.id);
  const unlocked = DEFS.filter((x) => d.unlocked[x.id]).length;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h4 className="section-title">{L("نظرة عامة", "Overview")}</h4>
        <div className="grid grid-cols-3 gap-2">
          <Tile label={L("المباريات", "Games")} value={games} />
          <Tile label={L("الانتصارات", "Wins")} value={wins} />
          <Tile label={L("نسبة الفوز", "Win rate")} value={pct(wins, games)} />
          <Tile label={L("التعادلات", "Draws")} value={d.aiD + d.onD} />
          <Tile label={L("الخسائر", "Losses")} value={d.aiL + d.onL} />
          <Tile label={L("الإنجازات", "Achievements")} value={`${unlocked}/${DEFS.length}`} />
        </div>
      </div>

      <div>
        <h4 className="section-title">{L("التصنيف (ELO)", "Rating (ELO)")}</h4>
        <div className="grid grid-cols-3 gap-2">
          <Tile label={L("تصنيفك الآن", "Rating now")} value={rating.elo} />
          <Tile label={L("أعلى تصنيف", "Highest rating")} value={Math.max(d.maxElo, rating.elo)} />
          <Tile label={L("مباريات مصنّفة", "Rated games")} value={rating.games} sub={`${rating.w}W · ${rating.d}D · ${rating.l}L`} />
        </div>
      </div>

      <div>
        <h4 className="section-title">{L("أونلاين", "Online")}</h4>
        <div className="grid grid-cols-3 gap-2">
          <Tile label={L("المباريات", "Games")} value={onG} sub={`${d.onW}W · ${d.onD}D · ${d.onL}L`} />
          <Tile label={L("الانتصارات", "Wins")} value={d.onW} />
          <Tile label={L("نسبة الفوز", "Win rate")} value={pct(d.onW, onG)} />
          <Tile label={L("سلسلة الفوز الحالية", "Current streak")} value={d.onStreak} />
          <Tile label={L("أطول سلسلة فوز", "Best win streak")} value={d.onBestStreak} />
          <Tile label={L("أطول سلسلة بلا خسارة", "Best unbeaten run")} value={d.onBestUnbeaten} />
          <Tile label={L("فوز بنفاد الوقت", "Wins on time")} value={d.timeoutWins} />
          <Tile label={L("استسلام الخصم", "Opponent resigned")} value={d.resignWins} />
        </div>
      </div>

      <div>
        <h4 className="section-title">{L("ضد الذكاء الاصطناعي", "Against the AI")}</h4>
        <div className="grid grid-cols-3 gap-2">
          <Tile label={L("المباريات", "Games")} value={aiG} sub={`${d.aiW}W · ${d.aiD}D · ${d.aiL}L`} />
          <Tile label={L("الانتصارات", "Wins")} value={d.aiW} />
          <Tile label={L("نسبة الفوز", "Win rate")} value={pct(d.aiW, aiG)} />
          <Tile label={L("أقوى ذكاء هزمته", "Strongest AI beaten")} value={fmtElo(d.bestAiElo)} />
          <Tile label={L("مستويات هُزمت", "Levels beaten")} value={`${d.beaten.length}/9`} />
          <Tile label={L("هزائم UNBEATEN", "UNBEATEN beaten")} value={d.bossWins} />
          <Tile label={L("سلسلة الفوز الحالية", "Current streak")} value={d.aiStreak} />
          <Tile label={L("أطول سلسلة فوز", "Best win streak")} value={d.aiBestStreak} />
          <Tile label={L("فوز بلا مساعدة", "Unaided wins")} value={d.pure} />
        </div>
      </div>

      <div>
        <h4 className="section-title">{L("أرقام قياسية", "Records")}</h4>
        <div className="grid grid-cols-3 gap-2">
          <Tile label={L("أسرع كش مات", "Fastest mate")} value={d.fastestMoves > 0 ? `${d.fastestMoves} ${L("نقلة", "mv")}` : "—"} />
          <Tile label={L("أسرع وقت", "Fastest time")} value={fmtSec(d.fastestSec)} />
          <Tile label={L("أطول مباراة", "Longest game")} value={d.longestGame > 0 ? `${d.longestGame} ${L("نقلة", "mv")}` : "—"} />
          <Tile label={L("فوز دون خسارة قطعة", "Flawless wins")} value={d.flawless} />
          <Tile label={L("عودات مذهلة", "Comebacks")} value={d.comeback} />
          <Tile label={L("كش مات", "Checkmates")} value={d.mates} />
        </div>
      </div>

      <div>
        <h4 className="section-title">{L("أسلوب اللعب", "Play style")}</h4>
        <div className="grid grid-cols-3 gap-2">
          <Tile label={L("نقلاتك", "Your moves")} value={d.moves} />
          <Tile label={L("قطع أخذتها", "Pieces captured")} value={d.captures} />
          <Tile label={L("ترقيات", "Promotions")} value={d.promos} />
          <Tile label={L("تبييت", "Castles")} value={d.castles} />
          <Tile label={L("فوز بالأبيض", "Wins as white")} value={d.whiteWins} />
          <Tile label={L("فوز بالأسود", "Wins as black")} value={d.blackWins} />
          <Tile label={L("أيام اللعب", "Days played")} value={d.days} />
          <Tile label={L("أيام متتالية الآن", "Day streak now")} value={liveDayStreak(d)} />
          <Tile label={L("أطول أيام متتالية", "Best day streak")} value={dash(d.bestDayStreak)} />
        </div>
      </div>

      {levelRows.length > 0 && (
        <div>
          <h4 className="section-title">{L("سجل المستويات", "Record by level")}</h4>
          <div className="flex flex-col gap-1.5">
            {levelRows.map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-[12px]">
                <span className="font-bold text-white">{r.id === 100 ? t("lvCustom") : t(`lv${r.id}` as TKey)}</span>
                <span className="font-semibold text-slate-300" dir="ltr">
                  {r.w}W · {r.d}D · {r.l}L
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── achievements list ────────────────────────────────────────
function ListPane({ ar, d, done }: { ar: boolean; d: AchData; done: number }) {
  const [filter, setFilter] = useState<Filter>("all");
  const total = DEFS.length;
  const L = (a: string, e: string) => (ar ? a : e);

  const shown = (cat: string) =>
    DEFS.filter((x) => x.cat === cat).filter((x) => (filter === "all" ? true : filter === "done" ? !!d.unlocked[x.id] : !d.unlocked[x.id]));

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
        <div className="flex items-baseline justify-between">
          <span className="text-[11px] font-bold uppercase tracking-widest text-slate-400">{L("إنجازاتك", "Your achievements")}</span>
          <span className="text-lg font-black text-white" dir="ltr">
            {done} / {total}
          </span>
        </div>
        <Bar value={done} goal={total} />
      </div>

      <div className="seg grid-cols-3">
        {(["all", "done", "todo"] as const).map((k) => (
          <button key={k} onClick={() => (sfx.click(), setFilter(k))} aria-pressed={filter === k} className={`seg-item ${filter === k ? "seg-item-active" : ""}`}>
            {k === "all" ? L("الكل", "All") : k === "done" ? L("المفتوحة", "Unlocked") : L("المقفلة", "Locked")}
          </button>
        ))}
      </div>

      {CATS.map((c) => {
        const list = shown(c.id);
        if (!list.length) return null;
        const got = DEFS.filter((x) => x.cat === c.id && d.unlocked[x.id]).length;
        const all = DEFS.filter((x) => x.cat === c.id).length;
        return (
          <div key={c.id}>
            <h4 className="section-title">
              {ar ? c.ar : c.en} · {got}/{all}
            </h4>
            <div className="flex flex-col gap-2">
              {list.map((def) => (
                <Row key={def.id} def={def} d={d} ar={ar} />
              ))}
            </div>
          </div>
        );
      })}

      {filter !== "all" && DEFS.every((x) => (filter === "done" ? !d.unlocked[x.id] : !!d.unlocked[x.id])) && (
        <p className="rounded-2xl border border-white/10 bg-white/5 px-4 py-5 text-center text-xs text-slate-400">
          {filter === "done" ? L("لم تفتح أي إنجاز بعد… ابدأ اللعب!", "Nothing unlocked yet… start playing!") : L("فتحت كل الإنجازات! 👏", "You unlocked everything! 👏")}
        </p>
      )}
    </div>
  );
}

function Bar({ value, goal }: { value: number; goal: number }) {
  const p = goal > 0 ? Math.max(0, Math.min(100, (value / goal) * 100)) : 0;
  return (
    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-black/30" dir="ltr">
      <div className="h-full rounded-full bg-sky-300/80 transition-[width] duration-500" style={{ width: `${p}%` }} />
    </div>
  );
}

const dateOf = (ts: number, ar: boolean) => {
  try {
    return new Date(ts).toLocaleDateString(ar ? "ar" : "en", { year: "numeric", month: "short", day: "numeric" });
  } catch {
    return "";
  }
};

function Row({ def, d, ar }: { def: AchDef; d: AchData; ar: boolean }) {
  const at = d.unlocked[def.id];
  const text = ar ? def.ar : def.en;
  const v = def.val(d);
  const ok = !!at || isDone(def, d);
  return (
    <div className={`flex items-center gap-3 rounded-2xl border px-3 py-2.5 ${ok ? "border-sky-300/30 bg-sky-300/10" : "border-white/10 bg-white/5"}`}>
      <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl text-2xl ${ok ? "bg-sky-300/20" : "bg-black/25 opacity-50 grayscale"}`} aria-hidden>
        {def.icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className={`truncate text-[13px] font-extrabold ${ok ? "text-white" : "text-slate-300"}`}>{text.t}</span>
          {ok && <span className="shrink-0 text-xs font-black text-emerald-300">✓</span>}
        </div>
        <p className="text-[11px] leading-snug text-slate-400">{text.d}</p>
        {ok ? (
          at ? (
            <p className="mt-0.5 text-[10px] text-slate-500">{dateOf(at, ar)}</p>
          ) : null
        ) : def.inverse ? (
          <p className="mt-0.5 text-[10px] text-slate-500" dir="ltr">
            {v > 0 ? `${ar ? "رقمك" : "Yours"}: ${def.id.startsWith("fastsec") ? fmtSec(v) : v}` : ""}
          </p>
        ) : (
          <>
            <Bar value={v} goal={def.goal} />
            <p className="mt-0.5 text-[10px] text-slate-500" dir="ltr">
              {Math.min(v, def.goal)} / {def.goal}
            </p>
          </>
        )}
      </div>
    </div>
  );
}

// ── toast: shown on top of any screen when an achievement is unlocked (never blocks touches) ──
export function AchievementToast({ lang }: { lang: Lang }) {
  const [queue, setQueue] = useState<AchDef[]>([]);
  const [shown, setShown] = useState<AchDef | null>(null);

  useEffect(() => onUnlock((defs) => setQueue((q) => [...q, ...defs])), []);

  useEffect(() => {
    if (shown || queue.length === 0) return;
    // small delay so the "you won / lost" sound and dialog come first
    const id = setTimeout(() => {
      setShown(queue[0]);
      setQueue((q) => q.slice(1));
      sfx.achieve();
    }, 900);
    return () => clearTimeout(id);
  }, [queue, shown]);

  useEffect(() => {
    if (!shown) return;
    const id = setTimeout(() => setShown(null), 3800);
    return () => clearTimeout(id);
  }, [shown]);

  if (!shown) return null;
  const ar = lang === "ar";
  const text = ar ? shown.ar : shown.en;
  return (
    <div className="pointer-events-none fixed inset-x-0 z-[90] flex justify-center px-3" style={{ top: "calc(env(safe-area-inset-top, 0px) + 10px)" }} role="status" aria-live="polite">
      <div key={shown.id} className="rise flex max-w-[360px] items-center gap-3 rounded-2xl border border-sky-300/40 bg-[#14212c]/95 px-4 py-2.5 shadow-2xl backdrop-blur">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sky-300/20 text-2xl">{shown.icon}</div>
        <div className="min-w-0">
          <div className="text-[10px] font-bold uppercase tracking-widest text-sky-300">{ar ? "إنجاز جديد!" : "Achievement unlocked!"}</div>
          <div className="truncate text-sm font-extrabold text-white">{text.t}</div>
          <div className="truncate text-[11px] text-slate-400">{text.d}</div>
        </div>
      </div>
    </div>
  );
}
