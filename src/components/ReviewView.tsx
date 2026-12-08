import { useCallback, useEffect, useMemo, useState } from "react";
import { Chess, type Move } from "chess.js";
import { Chessboard } from "react-chessboard";
import type { Engine } from "../engine/engine";
import type { Level } from "../engine/levels";
import { analyzeGame, CLASS_ORDER, reviewLevel, type MoveClass, type ReviewResult } from "../engine/review";
import type { Lang, TKey } from "../lib/i18n";
import { sfx } from "../lib/sound";
import { BOARD_THEMES, type BoardTheme, type Side } from "../lib/storage";
import { IconBack, IconChart, IconFirst, IconLast, IconNext, IconPause, IconPlay, IconPrev } from "./Icons";
import { CUSTOM_PIECES } from "./Pieces";
import { useProfile } from "../lib/profile";

interface Props {
  t: (k: TKey) => string;
  lang: Lang;
  engine: Engine;
  pgn: string;
  level: Level;
  playerColor: Side;
  theme: BoardTheme;
  /** online games: the human opponent's name (instead of the engine label) */
  opponentName?: string;
  onClose: () => void;
}

export const CLS_STYLE: Record<MoveClass, { color: string; sym: string }> = {
  best: { color: "#5fe3a1", sym: "★" },
  excellent: { color: "#7be495", sym: "✓" },
  good: { color: "#7cc4ff", sym: "•" },
  inaccuracy: { color: "#f6c453", sym: "?!" },
  mistake: { color: "#fb923c", sym: "?" },
  blunder: { color: "#f87171", sym: "??" },
};

function Badge({ cls, size = 18 }: { cls: MoveClass; size?: number }) {
  const s = CLS_STYLE[cls];
  return (
    <span
      className="inline-grid shrink-0 place-items-center rounded-full font-black leading-none text-slate-950"
      style={{ background: s.color, width: size, height: size, fontSize: size * 0.5 }}
      dir="ltr"
    >
      {s.sym}
    </span>
  );
}

function Ring({ value, label, sub, color }: { value: number; label: string; sub: string; color: string }) {
  const r = 19;
  const c = 2 * Math.PI * r;
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] p-2">
      <svg width="46" height="46" viewBox="0 0 46 46" className="shrink-0 -rotate-90">
        <circle cx="23" cy="23" r={r} fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="5" />
        <circle
          cx="23"
          cy="23"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - value / 100)}
          style={{ transition: "stroke-dashoffset .8s ease" }}
        />
        <text x="23" y="23" transform="rotate(90 23 23)" textAnchor="middle" dominantBaseline="central" fill="#fff" fontSize="13" fontWeight="800">
          {Math.round(value)}
        </text>
      </svg>
      <div className="min-w-0">
        <div className="truncate text-[12px] font-bold text-white">{label}</div>
        <div className="truncate text-[10px] text-slate-400">{sub}</div>
      </div>
    </div>
  );
}

export function ReviewView({ t, lang, engine, pgn, level, playerColor, theme, opponentName, onClose }: Props) {
  const profile = useProfile();
  const colors = BOARD_THEMES[theme];
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>({ done: 0, total: 1 });
  const [result, setResult] = useState<ReviewResult | null>(null);
  const [failed, setFailed] = useState(false);
  const orientation = playerColor === "w" ? "white" : "black";

  // positions of the game
  const { fens, verbose } = useMemo(() => {
    const g = new Chess();
    try {
      g.loadPgn(pgn);
    } catch {
      /* ignore */
    }
    const hist = g.history({ verbose: true }) as Move[];
    const w = new Chess();
    const f = [w.fen()];
    for (const m of hist) {
      w.move({ from: m.from, to: m.to, promotion: m.promotion });
      f.push(w.fen());
    }
    return { fens: f, verbose: hist };
  }, [pgn]);
  const last = fens.length - 1;

  // run the analysis once
  useEffect(() => {
    let dead = false;
    const run = async () => {
      try {
        const res = await analyzeGame(pgn, engine, reviewLevel(fens.length), (done, total) => !dead && setProgress({ done, total }), () => dead);
        if (dead) return;
        setProgress(null);
        if (res) setResult(res);
        else setFailed(true);
      } catch (e) {
        console.error("review failed", e);
        if (!dead) {
          setProgress(null);
          setFailed(true);
        }
      }
    };
    void run();
    return () => {
      dead = true;
      void engine.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const go = useCallback(
    (n: number) => {
      setIdx((cur) => {
        const next = Math.max(0, Math.min(last, n));
        if (next !== cur) sfx.nav();
        return next;
      });
    },
    [last],
  );

  // autoplay
  useEffect(() => {
    if (!playing) return;
    if (idx >= last) {
      setPlaying(false);
      return;
    }
    const id = setTimeout(() => go(idx + 1), 900);
    return () => clearTimeout(id);
  }, [playing, idx, last, go]);

  // keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowUp") go(idx - 1);
      else if (e.key === "ArrowRight" || e.key === "ArrowDown") go(idx + 1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(last);
      else if (e.key === " ") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else return;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, idx, last]);

  const cur = idx > 0 ? result?.moves[idx - 1] : undefined;
  const raw = idx > 0 ? verbose[idx - 1] : undefined;
  const winW = result ? result.winPct[idx] : 50;

  const squareStyles = useMemo(() => {
    const s: Record<string, React.CSSProperties> = {};
    if (raw) {
      const col = cur ? CLS_STYLE[cur.cls].color : "#7cc4d8";
      s[raw.from] = { backgroundColor: `${col}55` };
      s[raw.to] = { backgroundColor: `${col}88` };
    }
    return s;
  }, [raw, cur]);

  const showBest = !!cur && !!cur.bestUci && (cur.cls === "inaccuracy" || cur.cls === "mistake" || cur.cls === "blunder");
  const arrows = showBest && cur!.bestUci ? [{ startSquare: cur!.bestUci.slice(0, 2), endSquare: cur!.bestUci.slice(2, 4), color: "rgba(60,220,140,0.9)" }] : [];

  const engineName = opponentName ?? (level.unbeatable ? "UNBEATEN" : `${t("engine")} · ${t(level.key as TKey)}`);
  const sideLabel = (side: Side) => (side === playerColor ? profile.name : engineName);

  // eval graph
  const W = 300;
  const H = 72;
  const graph = useMemo(() => {
    if (!result) return null;
    const n = result.winPct.length - 1 || 1;
    const pts = result.winPct.map((v, i) => [(i / n) * W, H - (v / 100) * H] as const);
    const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
    return { line, area: `${line} L${W} ${H} L0 ${H} Z`, n };
  }, [result]);

  const accColor = (v: number) => (v >= 90 ? "#5fe3a1" : v >= 75 ? "#7cc4ff" : v >= 60 ? "#f6c453" : "#fb923c");

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div className="menu-bg" aria-hidden />
      <div className="relative z-10 mx-auto flex h-full w-full max-w-6xl flex-col gap-2 px-3 py-2 sm:px-6">
        {/* header */}
        <div className="flex shrink-0 items-center justify-between gap-2">
          <button onClick={onClose} className="icon-btn" aria-label={t("back")}>
            <IconBack rtl={lang === "ar"} />
          </button>
          <div className="flex items-center gap-2">
            <IconChart className="text-sky-300" />
            <span className="text-sm font-extrabold text-white">{t("reviewTitle")}</span>
          </div>
          <span className="w-[38px]" />
        </div>

        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 landscape:flex-row landscape:gap-6">
          {/* board column */}
          <div className="review-col flex shrink-0 flex-col gap-1.5 landscape:shrink">
            <div className="flex items-stretch gap-2" dir="ltr">
              <div className="eval-bar" title={t("eval")}>
                <div className={`flex h-full w-full ${orientation === "white" ? "flex-col-reverse" : "flex-col"}`}>
                  <div className="eval-white" style={{ height: `${winW}%` }} />
                  <div className="flex-1 bg-slate-900" />
                </div>
                <span className={`eval-label ${winW >= 50 ? (orientation === "white" ? "bottom-1 text-slate-900" : "top-1 text-slate-900") : orientation === "white" ? "top-1 text-white" : "bottom-1 text-white"}`}>
                  {result ? result.evalText[idx] : ""}
                </span>
              </div>
              <div className="board-frame flex-1">
                <Chessboard
                  options={{
                    id: "unbeaten-review-board",
                    position: fens[idx],
                    boardOrientation: orientation,
                    allowDragging: false,
                    squareStyles,
                    arrows,
                    allowDrawingArrows: false,
                    animationDurationInMs: 200,
                    pieces: CUSTOM_PIECES,
                    showNotation: false, // no a–h / 1–8 square labels on the board
                    darkSquareStyle: { backgroundColor: colors.dark },
                    lightSquareStyle: { backgroundColor: colors.light },
                    boardStyle: { borderRadius: 8, overflow: "hidden" },
                  }}
                />
              </div>
            </div>

            {/* transport */}
            <div className="grid grid-cols-5 gap-2" dir="ltr">
              <button className="ctl-btn !py-2.5" onClick={() => go(0)} disabled={idx === 0} aria-label={t("start")}>
                <IconFirst />
              </button>
              <button className="ctl-btn !py-2.5" onClick={() => go(idx - 1)} disabled={idx === 0} aria-label={t("prev")}>
                <IconPrev />
              </button>
              <button className="ctl-btn ctl-btn-accent !py-2.5" onClick={() => (idx >= last ? (go(0), setPlaying(true)) : setPlaying(!playing))} aria-label={playing ? t("pause") : t("autoplay")}>
                {playing ? <IconPause /> : <IconPlay />}
              </button>
              <button className="ctl-btn !py-2.5" onClick={() => go(idx + 1)} disabled={idx === last} aria-label={t("next")}>
                <IconNext />
              </button>
              <button className="ctl-btn !py-2.5" onClick={() => go(last)} disabled={idx === last} aria-label={t("endPos")}>
                <IconLast />
              </button>
            </div>
          </div>

          {/* summary column – compact, never scrolls */}
          <aside className="review-side flex shrink-0 flex-col gap-1.5">
            {progress && (
              <div className="panel">
                <div className="mb-2 flex items-center gap-2 text-sm font-bold text-white">
                  <span className="think-dots text-sky-300">
                    <i />
                    <i />
                    <i />
                  </span>
                  {t("analyzing")}
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-gradient-to-r from-sky-300 to-sky-500 transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
                </div>
                <p className="mt-2 text-[11px] text-slate-400">{t("analyzingHint")} · {progress.done}/{progress.total}</p>
              </div>
            )}

            {failed && <div className="panel text-center text-sm text-slate-300">{t("noReviewMoves")}</div>}

            {result && (
              <>
                <div className="flex gap-1.5">
                  {(["w", "b"] as const)
                    .slice()
                    .sort((a) => (a === playerColor ? -1 : 1))
                    .map((side) => (
                      <Ring key={side} value={result.accuracy[side]} label={sideLabel(side)} sub={`${t("accuracy")} · ${side === "w" ? t("whiteSide") : t("blackSide")}`} color={accColor(result.accuracy[side])} />
                    ))}
                </div>

                {/* move quality counts: you · opponent */}
                <div className="grid grid-cols-6 gap-1" dir="ltr">
                  {CLASS_ORDER.map((c) => (
                    <div key={c} title={t(`cls_${c}` as TKey)} className="flex flex-col items-center gap-0.5 rounded-xl border border-white/10 bg-white/[0.04] py-1.5">
                      <Badge cls={c} size={16} />
                      <span className="text-[11px] font-bold leading-none text-white">
                        {result.counts[playerColor][c]}
                        <span className="font-semibold text-slate-500"> · {result.counts[playerColor === "w" ? "b" : "w"][c]}</span>
                      </span>
                    </div>
                  ))}
                </div>

                {graph && (
                  <div className="panel !p-2 [@media(max-height:430px)]:hidden">
                    <svg
                      viewBox={`0 0 ${W} ${H}`}
                      className="h-10 w-full cursor-pointer overflow-hidden rounded-lg bg-slate-900"
                      preserveAspectRatio="none"
                      aria-label={t("evalGraph")}
                      onPointerDown={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        go(Math.round(((e.clientX - r.left) / r.width) * graph.n));
                      }}
                    >
                      <path d={graph.area} fill="#e6edf5" />
                      <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="rgba(120,140,170,.55)" strokeWidth="0.6" strokeDasharray="3 3" />
                      <line x1={(idx / graph.n) * W} x2={(idx / graph.n) * W} y1="0" y2={H} stroke="#7cc4d8" strokeWidth="1.6" />
                    </svg>
                  </div>
                )}

                {/* current move (no square names – just the quality) */}
                <div className="panel flex min-h-[48px] items-center !p-2.5">
                  {cur ? (
                    <div className="flex items-center gap-3">
                      <Badge cls={cur.cls} size={26} />
                      <div className="min-w-0">
                        <div className="text-[13px] font-extrabold text-white">
                          {Math.ceil(idx / 2)} · <span style={{ color: CLS_STYLE[cur.cls].color }}>{t(`cls_${cur.cls}` as TKey)}</span>
                        </div>
                        {showBest && <div className="text-[11px] text-emerald-300">{t("bestArrow")}</div>}
                      </div>
                    </div>
                  ) : (
                    <div className="w-full text-center text-[13px] text-slate-400">{t("startPos")}</div>
                  )}
                </div>
              </>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
