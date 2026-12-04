import { memo, useEffect, useRef, useState } from "react";
import type { Move, PieceSymbol } from "chess.js";
import { newDemoGame, stepDemo, type DemoGame, type DemoResult, type Style } from "../lib/demoChess";
import type { Lang } from "../lib/i18n";
import { BOARD_THEMES, type BoardTheme } from "../lib/storage";
import { PieceSvg } from "./Pieces";

/**
 * Two AIs play chess while the update downloads. A different game every time; when a game ends
 * and the update is still running a new one starts. The loop is stopped completely while the
 * app is hidden / minimised / closed to the tray (`running` = false) so it costs nothing.
 */
interface P {
  id: number;
  t: PieceSymbol;
  c: "w" | "b";
  sq: string;
}

const STYLE_LABEL: Record<Style["id"], { ar: string; en: string }> = {
  aggressive: { ar: "هجومي", en: "Aggressive" },
  positional: { ar: "تمركزي", en: "Positional" },
  tactical: { ar: "تكتيكي", en: "Tactical" },
  solid: { ar: "متحفّظ", en: "Solid" },
  wild: { ar: "مغامر", en: "Wild" },
};

let uid = 0;
const fromBoard = (g: DemoGame): P[] => {
  const out: P[] = [];
  g.chess.board().forEach((row) =>
    row.forEach((p) => {
      if (p) out.push({ id: ++uid, t: p.type, c: p.color, sq: p.square });
    }),
  );
  return out;
};

/** keeps piece identities (so they glide) while following a move */
function applyMove(ps: P[], m: Move): P[] {
  const ep = m.flags.includes("e") ? m.to[0] + m.from[1] : null;
  let next = ps.filter((p) => !(m.flags.includes("c") && p.sq === m.to) && p.sq !== ep);
  next = next.map((p) => (p.sq === m.from ? { ...p, sq: m.to, t: (m.promotion as PieceSymbol) ?? p.t } : p));
  const rank = m.color === "w" ? "1" : "8";
  if (m.flags.includes("k")) next = next.map((p) => (p.sq === `h${rank}` ? { ...p, sq: `f${rank}` } : p));
  if (m.flags.includes("q")) next = next.map((p) => (p.sq === `a${rank}` ? { ...p, sq: `d${rank}` } : p));
  return next;
}

/** safety net: if the tracked pieces ever disagree with the real position, rebuild them */
const consistent = (ps: P[], g: DemoGame) => {
  const a = ps.map((p) => `${p.sq}${p.c}${p.t}`).sort().join();
  const b: string[] = [];
  g.chess.board().forEach((row) => row.forEach((p) => p && b.push(`${p.square}${p.color}${p.type}`)));
  return a === b.sort().join();
};

const xy = (sq: string) => ({ x: sq.charCodeAt(0) - 97, y: 8 - Number(sq[1]) });

function usePageVisible() {
  const [v, setV] = useState(typeof document === "undefined" ? true : !document.hidden);
  useEffect(() => {
    const on = () => setV(!document.hidden);
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return v;
}

function resultText(r: DemoResult, g: DemoGame, lang: Lang): string {
  if (r.kind === "mate") {
    const w = r.winner === "w" ? g.white.name : g.black.name;
    return lang === "ar" ? `كش مات — ${w} يفوز` : `Checkmate — ${w} wins`;
  }
  const ar = { stalemate: "تعادل بالجمود", repetition: "تعادل بتكرار النقلات", material: "تعادل — قطع غير كافية", fifty: "تعادل", limit: "تعادل" };
  const en = { stalemate: "Stalemate", repetition: "Draw by repetition", material: "Draw — insufficient material", fifty: "Draw", limit: "Draw" };
  return (lang === "ar" ? ar : en)[r.why];
}

function ChessShowcaseImpl({ running, lang, theme }: { running: boolean; lang: Lang; theme: BoardTheme }) {
  const visible = usePageVisible();
  const live = running && visible;
  const gameRef = useRef<DemoGame | null>(null);
  const overRef = useRef<DemoResult | null>(null);
  const [pieces, setPieces] = useState<P[]>([]);
  const [last, setLast] = useState<{ from: string; to: string } | null>(null);
  const [san, setSan] = useState("");
  const [turn, setTurn] = useState<"w" | "b">("w");
  const [round, setRound] = useState(1);
  const [ply, setPly] = useState(0);
  const [result, setResult] = useState<DemoResult | null>(null);
  const [, force] = useState(0);
  const colors = BOARD_THEMES[theme];

  const begin = (n: number) => {
    const g = newDemoGame();
    gameRef.current = g;
    overRef.current = null;
    setPieces(fromBoard(g));
    setLast(null);
    setSan("");
    setTurn(g.chess.turn());
    setPly(g.ply);
    setResult(null);
    setRound(n);
    force((x) => x + 1);
  };

  // first game
  useEffect(() => {
    if (!gameRef.current) begin(1);
  }, []);

  // the game loop – only exists while the page is visible and the update is running
  useEffect(() => {
    if (!live) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const loop = () => {
      if (!alive) return;
      const g = gameRef.current;
      if (!g) return;
      if (overRef.current) {
        // result was shown long enough → next game (a different one)
        begin(round + 1);
        timer = setTimeout(loop, 900);
        return;
      }
      const step = stepDemo(g);
      if (!step) {
        overRef.current = { kind: "draw", why: "limit" };
        setResult(overRef.current);
        timer = setTimeout(loop, 3200);
        return;
      }
      setPieces((ps) => {
        const n = applyMove(ps, step.move);
        return consistent(n, g) ? n : fromBoard(g);
      });
      setLast({ from: step.move.from, to: step.move.to });
      setSan(step.move.san);
      setTurn(g.chess.turn());
      setPly(g.ply);
      if (step.over) {
        overRef.current = step.over;
        setResult(step.over);
        timer = setTimeout(loop, 3400);
      } else {
        timer = setTimeout(loop, 650 + Math.random() * 450);
      }
    };
    timer = setTimeout(loop, 450);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // `round` is read through the closure of the effect run that started the loop; it re-subscribes when it changes
  }, [live, round]);

  const g = gameRef.current;
  if (!g) return null;

  const bar = (side: "w" | "b") => {
    const pl = side === "w" ? g.white : g.black;
    const thinking = !result && turn === side && live;
    return (
      <div className="flex items-center justify-between gap-2 px-1 text-[12px]">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`inline-block h-3 w-3 shrink-0 rounded-full border ${side === "w" ? "border-slate-500 bg-slate-100" : "border-slate-500 bg-slate-800"}`} />
          <span className="truncate font-bold text-slate-100" dir="ltr">
            {pl.name}
          </span>
          <span className="truncate text-[10px] text-slate-400">AI · {STYLE_LABEL[pl.style.id][lang]}</span>
        </div>
        <span className={`dots shrink-0 text-amber-300 ${thinking ? "opacity-100" : "opacity-0"}`} aria-hidden>
          <i />
          <i />
          <i />
        </span>
      </div>
    );
  };

  return (
    <div className="mx-auto w-full" aria-label={lang === "ar" ? "مباراة شطرنج بين ذكاءين اصطناعيين" : "AI vs AI chess game"}>
      <div className="mb-1.5 flex items-center justify-between px-1 text-[10px] uppercase tracking-widest text-slate-500">
        <span>
          {lang === "ar" ? "مباراة" : "Game"} {round}
        </span>
        <span dir="ltr">
          {ply > 0 ? `${Math.ceil(ply / 2)}. ${san}` : ""}
        </span>
      </div>
      {bar("b")}
      <div
        dir="ltr"
        className="relative mx-auto my-1.5 aspect-square w-full overflow-hidden rounded-xl border border-white/10 shadow-[0_10px_40px_rgba(0,0,0,0.55)]"
        style={{ background: colors.light }}
      >
        {/* squares */}
        {Array.from({ length: 64 }, (_, i) => {
          const f = i % 8;
          const r = Math.floor(i / 8);
          const sq = `${String.fromCharCode(97 + f)}${8 - r}`;
          const hl = last && (last.from === sq || last.to === sq);
          return (
            <div
              key={sq}
              className="absolute"
              style={{ left: `${f * 12.5}%`, top: `${r * 12.5}%`, width: "12.5%", height: "12.5%", background: (f + r) % 2 ? colors.dark : colors.light }}
            >
              {hl && <div className="absolute inset-0 bg-amber-300/45" />}
            </div>
          );
        })}
        {/* pieces – transform transitions only (GPU friendly) */}
        {pieces.map((p) => {
          const { x, y } = xy(p.sq);
          return (
            <div
              key={p.id}
              className="demo-piece absolute left-0 top-0"
              style={{ width: "12.5%", height: "12.5%", transform: `translate(${x * 100}%, ${y * 100}%)` }}
            >
              <PieceSvg type={p.t} color={p.c} size="100%" />
            </div>
          );
        })}
        {result && (
          <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/85 to-transparent px-3 pb-3 pt-8 text-center text-sm font-extrabold text-amber-200">
            {resultText(result, g, lang)}
          </div>
        )}
      </div>
      {bar("w")}
    </div>
  );
}

export const ChessShowcase = memo(ChessShowcaseImpl);
