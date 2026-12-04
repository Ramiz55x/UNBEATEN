import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { Wordmark } from "./Logo";

interface Props {
  t: (k: TKey) => string;
  lang: Lang;
  engine: Engine;
  pgn: string;
  level: Level;
  playerColor: Side;
  theme: BoardTheme;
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
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <div className="flex flex-1 items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
      <svg width="64" height="64" viewBox="0 0 64 64" className="shrink-0 -rotate-90">
        <circle cx="32" cy="32" r={r} fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="6" />
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - value / 100)}
          style={{ transition: "stroke-dashoffset .8s ease" }}
        />
        <text x="32" y="32" transform="rotate(90 32 32)" textAnchor="middle" dominantBaseline="central" fill="#fff" fontSize="17" fontWeight="800">
          {Math.round(value)}
        </text>
      </svg>
      <div className="min-w-0">
        <div className="truncate text-sm font-bold text-white">{label}</div>
        <div className="text-[11px] text-slate-400">{sub}</div>
      </div>
    </div>
  );
}

export function ReviewView({ t, lang, engine, pgn, level, playerColor, theme, onClose }: Props) {
  const colors = BOARD_THEMES[theme];
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>({ done: 0, total: 1 });
  const [result, setResult] = useState<ReviewResult | null>(null);
  const [failed, setFailed] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const orientation = playerColor === "w" ? "white" : "black";

  // positions of the game
  const { fens, sans, verbose } = useMemo(() => {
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
    return { fens: f, sans: hist.map((m) => m.san), verbose: hist };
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

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>("[data-active='true']");
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [idx]);

  const cur = idx > 0 ? result?.moves[idx - 1] : undefined;
  const raw = idx > 0 ? verbose[idx - 1] : undefined;
  const winW = result ? result.winPct[idx] : 50;

  const squareStyles = useMemo(() => {
    const s: Record<string, React.CSSProperties> = {};
    if (raw) {
      const col = cur ? CLS_STYLE[cur.cls].color : "#4aa8ff";
      s[raw.from] = { backgroundColor: `${col}55` };
      s[raw.to] = { backgroundColor: `${col}88` };
    }
    return s;
  }, [raw, cur]);

  const showBest = !!cur && !!cur.bestUci && (cur.cls === "inaccuracy" || cur.cls === "mistake" || cur.cls === "blunder");
  const arrows = showBest && cur!.bestUci ? [{ startSquare: cur!.bestUci.slice(0, 2), endSquare: cur!.bestUci.slice(2, 4), color: "rgba(60,220,140,0.9)" }] : [];

  const engineName = level.unbeatable ? "UNBEATEN" : `${t("engine")} · ${t(level.key as TKey)}`;
  const sideLabel = (side: Side) => (side === playerColor ? t("you") : engineName);

  const pairs = useMemo(() => {
    const out: { n: number; wi: number; bi?: number }[] = [];
    for (let i = 0; i < sans.length; i += 2) out.push({ n: i / 2 + 1, wi: i, bi: i + 1 < sans.length ? i + 1 : undefined });
    return out;
  }, [sans]);

  const cell = (i: number | undefined) => {
    if (i === undefined) return <span />;
    const m = result?.moves[i];
    const active = idx === i + 1;
    return (
      <button data-active={active} onClick={() => go(i + 1)} className={`review-cell ${active ? "review-cell-active" : ""}`} dir="ltr">
        {m && <Badge cls={m.cls} size={14} />}
        <span>{sans[i]}</span>
      </button>
    );
  };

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
    <div className="relative min-h-full w-full">
      <div className="menu-bg" aria-hidden />
      <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-col gap-3 px-3 pb-8 pt-3 sm:px-6">
        {/* header */}
        <div className="flex items-center justify-between gap-2">
          <button onClick={onClose} className="ctl-btn !flex-none px-3" aria-label={t("back")}>
            <IconBack rtl={lang === "ar"} />
          </button>
          <div className="flex items-center gap-2">
            <IconChart className="text-amber-300" />
            <span className="text-sm font-extrabold text-white">{t("reviewTitle")}</span>
          </div>
          <Wordmark className="hidden text-xs text-white sm:block" />
          <span className="w-10 sm:hidden" />
        </div>

        <div className="flex flex-col items-center gap-4 lg:flex-row lg:items-start lg:justify-center">
          {/* board column */}
          <div className="flex w-full flex-col gap-2" style={{ maxWidth: "min(100%, calc(100dvh - 250px))", minWidth: 260 }}>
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
                    darkSquareStyle: { backgroundColor: colors.dark },
                    lightSquareStyle: { backgroundColor: colors.light },
                    boardStyle: { borderRadius: 8, overflow: "hidden" },
                    darkSquareNotationStyle: { color: colors.light, fontWeight: 700, fontSize: 10 },
                    lightSquareNotationStyle: { color: colors.dark, fontWeight: 700, fontSize: 10 },
                  }}
                />
              </div>
            </div>

            {/* transport */}
            <div className="grid grid-cols-5 gap-2" dir="ltr">
              <button className="ctl-btn !py-3" onClick={() => go(0)} disabled={idx === 0} aria-label={t("start")}>
                <IconFirst />
              </button>
              <button className="ctl-btn !py-3" onClick={() => go(idx - 1)} disabled={idx === 0} aria-label={t("prev")}>
                <IconPrev />
              </button>
              <button className="ctl-btn ctl-btn-gold !py-3" onClick={() => (idx >= last ? (go(0), setPlaying(true)) : setPlaying(!playing))} aria-label={playing ? t("pause") : t("autoplay")}>
                {playing ? <IconPause /> : <IconPlay />}
              </button>
              <button className="ctl-btn !py-3" onClick={() => go(idx + 1)} disabled={idx === last} aria-label={t("next")}>
                <IconNext />
              </button>
              <button className="ctl-btn !py-3" onClick={() => go(last)} disabled={idx === last} aria-label={t("endPos")}>
                <IconLast />
              </button>
            </div>
          </div>

          {/* side panel */}
          <aside className="flex w-full flex-col gap-3 lg:w-[380px]">
            {progress && (
              <div className="panel">
                <div className="mb-2 flex items-center gap-2 text-sm font-bold text-white">
                  <span className="think-dots text-amber-300">
                    <i />
                    <i />
                    <i />
                  </span>
                  {t("analyzing")}
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-gradient-to-r from-amber-300 to-amber-500 transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
                </div>
                <p className="mt-2 text-[11px] text-slate-400">{t("analyzingHint")} · {progress.done}/{progress.total}</p>
              </div>
            )}

            {failed && <div className="panel text-center text-sm text-slate-300">{t("noReviewMoves")}</div>}

            {result && (
              <>
                <div className="flex gap-2">
                  {(["w", "b"] as const)
                    .slice()
                    .sort((a) => (a === playerColor ? -1 : 1))
                    .map((side) => (
                      <Ring key={side} value={result.accuracy[side]} label={sideLabel(side)} sub={`${t("accuracy")} · ${side === "w" ? t("whiteSide") : t("blackSide")}`} color={accColor(result.accuracy[side])} />
                    ))}
                </div>

                <div className="panel !p-3">
                  <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-4 gap-y-1.5 text-xs" dir={lang === "ar" ? "rtl" : "ltr"}>
                    <span />
                    <span className="text-center text-[10px] font-bold text-slate-500">{sideLabel(playerColor)}</span>
                    <span className="text-center text-[10px] font-bold text-slate-500">{sideLabel(playerColor === "w" ? "b" : "w")}</span>
                    {CLASS_ORDER.map((c) => (
                      <div key={c} className="contents">
                        <span className="flex items-center gap-2 text-slate-200">
                          <Badge cls={c} size={16} />
                          {t(`cls_${c}` as TKey)}
                        </span>
                        <span className="text-center font-bold text-white">{result.counts[playerColor][c]}</span>
                        <span className="text-center font-bold text-slate-300">{result.counts[playerColor === "w" ? "b" : "w"][c]}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {graph && (
                  <div className="panel !p-3">
                    <div className="mb-1 text-[11px] font-bold uppercase tracking-[0.2em] text-slate-400">{t("evalGraph")}</div>
                    <svg
                      viewBox={`0 0 ${W} ${H}`}
                      className="h-[72px] w-full cursor-pointer overflow-hidden rounded-lg bg-slate-900"
                      preserveAspectRatio="none"
                      onPointerDown={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        go(Math.round(((e.clientX - r.left) / r.width) * graph.n));
                      }}
                    >
                      <path d={graph.area} fill="#e9eff8" />
                      <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="rgba(120,140,170,.55)" strokeWidth="0.6" strokeDasharray="3 3" />
                      <line x1={(idx / graph.n) * W} x2={(idx / graph.n) * W} y1="0" y2={H} stroke="#e0b34a" strokeWidth="1.6" />
                    </svg>
                  </div>
                )}

                {/* current move */}
                <div className="panel !p-3" style={{ minHeight: 78 }}>
                  {cur ? (
                    <div className="flex items-start gap-3">
                      <Badge cls={cur.cls} size={30} />
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-white" dir="ltr">
                          {Math.ceil(idx / 2)}
                          {idx % 2 === 1 ? "." : "..."} {cur.san}
                          <span className="ms-2 text-xs font-bold" style={{ color: CLS_STYLE[cur.cls].color }}>
                            {t(`cls_${cur.cls}` as TKey)}
                          </span>
                        </div>
                        {showBest && cur.bestSan && (
                          <div className="mt-1 text-xs text-slate-300">
                            {t("bestWas")}: <b className="text-emerald-300" dir="ltr">{cur.bestSan}</b>
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="py-2 text-center text-sm text-slate-400">{t("startPos")}</div>
                  )}
                </div>
              </>
            )}

            {/* move list */}
            <div className="panel !p-3">
              <div className="mb-2 text-[11px] font-bold uppercase tracking-[0.2em] text-slate-400">{t("moves")}</div>
              <div ref={listRef} className="max-h-56 overflow-y-auto pe-1" dir="ltr">
                {pairs.map((p) => (
                  <div key={p.n} className="grid grid-cols-[30px_1fr_1fr] items-center gap-1 py-0.5">
                    <span className="text-xs text-slate-500">{p.n}.</span>
                    {cell(p.wi)}
                    {cell(p.bi)}
                  </div>
                ))}
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
