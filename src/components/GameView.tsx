import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess, type Move, type Square } from "chess.js";
import { Chessboard } from "react-chessboard";
import type { Engine, SearchInfo } from "../engine/engine";
import { HINT_LEVEL, type Level } from "../engine/levels";
import type { Lang, TKey } from "../lib/i18n";
import { BOARD_THEMES, saveGame, saveLast, type BoardTheme, type Side } from "../lib/storage";
import { sfx } from "../lib/sound";
import type { UpdateState } from "../lib/updater";
import { IconBack, IconBulb, IconChart, IconFlag, IconFlip, IconHome, IconRefresh, IconSoundOff, IconSoundOn, IconUndo } from "./Icons";
import { CrescentMark, Wordmark } from "./Logo";
import { UpdateBadge } from "./Menu";
import { CUSTOM_PIECES, PieceSvg, type PieceType } from "./Pieces";
import { ReviewView } from "./ReviewView";

interface Props {
  t: (k: TKey) => string;
  lang: Lang;
  engine: Engine;
  level: Level;
  playerColor: Side;
  initialPgn: string | null;
  sound: boolean;
  theme: BoardTheme;
  toggleSound: () => void;
  update: { state: UpdateState; percent?: number; apply: () => void };
  onResult: (r: "w" | "d" | "l") => void;
  onExit: () => void;
  onRematch: () => void;
}

type Over = { result: "w" | "d" | "l"; reason: TKey } | null;

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const START: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };

function material(fen: string) {
  const board = fen.split(" ")[0];
  const w: Record<string, number> = { p: 0, n: 0, b: 0, r: 0, q: 0 };
  const b: Record<string, number> = { p: 0, n: 0, b: 0, r: 0, q: 0 };
  for (const ch of board) {
    const lower = ch.toLowerCase();
    if (!(lower in w)) continue;
    if (ch === lower) b[lower]++;
    else w[lower]++;
  }
  // captured BY white = black pieces missing ; captured BY black = white pieces missing
  const byWhite: string[] = [];
  const byBlack: string[] = [];
  let scoreW = 0;
  let scoreB = 0;
  for (const k of ["q", "r", "b", "n", "p"]) {
    for (let i = 0; i < Math.max(0, START[k] - b[k]); i++) {
      byWhite.push(k);
      scoreW += VALUE[k];
    }
    for (let i = 0; i < Math.max(0, START[k] - w[k]); i++) {
      byBlack.push(k);
      scoreB += VALUE[k];
    }
  }
  return { byWhite, byBlack, diff: scoreW - scoreB };
}

function formatEval(e: { cp?: number; mate?: number } | null) {
  if (!e) return "0.0";
  if (e.mate !== undefined) return `${e.mate > 0 ? "" : "-"}M${Math.abs(e.mate)}`;
  const v = (e.cp ?? 0) / 100;
  return `${v > 0 ? "+" : ""}${v.toFixed(1)}`;
}

function whiteShare(e: { cp?: number; mate?: number } | null) {
  if (!e) return 50;
  if (e.mate !== undefined) return e.mate > 0 ? 100 : 0;
  const cp = e.cp ?? 0;
  return 50 + 50 * (2 / (1 + Math.exp(-cp / 350)) - 1);
}

export function GameView({ t, lang, engine, level, playerColor, initialPgn, sound, theme, toggleSound, update, onResult, onExit, onRematch }: Props) {
  const chessRef = useRef(new Chess());
  const token = useRef(0);
  const reported = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);

  const [fen, setFen] = useState(() => {
    if (initialPgn) {
      try {
        chessRef.current.loadPgn(initialPgn);
      } catch {
        chessRef.current.reset();
      }
    }
    return chessRef.current.fen();
  });
  const [moves, setMoves] = useState<Move[]>(() => chessRef.current.history({ verbose: true }));
  const [selected, setSelected] = useState<Square | null>(null);
  const [thinking, setThinking] = useState(false);
  const [info, setInfo] = useState<SearchInfo | null>(null);
  const [evalW, setEvalW] = useState<{ cp?: number; mate?: number } | null>(null);
  const [orientation, setOrientation] = useState<"white" | "black">(playerColor === "w" ? "white" : "black");
  const [hint, setHint] = useState<{ from: string; to: string } | null>(null);
  const [hintBusy, setHintBusy] = useState(false);
  const [promo, setPromo] = useState<{ from: Square; to: Square } | null>(null);
  const [over, setOver] = useState<Over>(null);
  const [showOver, setShowOver] = useState(true);
  const [confirmResign, setConfirmResign] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const colors = BOARD_THEMES[theme];

  const c = chessRef.current;
  const lastMove = moves.length ? moves[moves.length - 1] : null;
  const playerTurn = c.turn() === playerColor;
  const canMove = !thinking && !over && playerTurn && !promo;
  const boss = !!level.unbeatable;

  // ── helpers ────────────────────────────────────────────────
  const sync = useCallback(() => {
    const ch = chessRef.current;
    setFen(ch.fen());
    setMoves(ch.history({ verbose: true }));
  }, []);

  const finish = useCallback(
    (result: "w" | "d" | "l", reason: TKey) => {
      setOver({ result, reason });
      setShowOver(true);
      saveGame(null);
      const done = chessRef.current;
      if (done.history().length > 0) saveLast({ pgn: done.pgn(), level: level.id, playerColor, result, reason, at: Date.now() });
      if (!reported.current) {
        reported.current = true;
        onResult(result);
      }
      if (result === "w") sfx.win();
      else if (result === "l") sfx.lose();
      else sfx.draw();
    },
    [onResult, level.id, playerColor],
  );

  const checkEnd = useCallback((): boolean => {
    const ch = chessRef.current;
    if (!ch.isGameOver()) return false;
    if (ch.isCheckmate()) finish(ch.turn() === playerColor ? "l" : "w", "checkmate");
    else if (ch.isStalemate()) finish("d", "stalemate");
    else if (ch.isThreefoldRepetition()) finish("d", "repetition");
    else if (ch.isInsufficientMaterial()) finish("d", "insufficient");
    else finish("d", "fifty");
    return true;
  }, [finish, playerColor]);

  const playSound = (mv: Move) => {
    if (mv.san.includes("+") || mv.san.includes("#")) sfx.check();
    else if (mv.promotion) sfx.promote();
    else if (mv.captured) sfx.capture();
    else if (mv.flags.includes("k") || mv.flags.includes("q")) sfx.castle();
    else sfx.move();
  };

  const persist = useCallback(() => {
    const ch = chessRef.current;
    if (ch.isGameOver()) return;
    saveGame({ pgn: ch.pgn(), fen: ch.fen(), level: level.id, playerColor });
  }, [level.id, playerColor]);

  const runEngine = useCallback(async () => {
    const id = ++token.current;
    const ch = chessRef.current;
    if (ch.isGameOver()) return;
    setThinking(true);
    setInfo(null);
    setHint(null);
    const turn = ch.turn();
    const res = await engine.search(ch.fen(), level, (i) => {
      if (token.current !== id) return;
      setInfo(i);
      if (i.cp !== undefined || i.mate !== undefined) {
        const s = turn === "w" ? 1 : -1;
        setEvalW({ cp: i.cp !== undefined ? i.cp * s : undefined, mate: i.mate !== undefined ? i.mate * s : undefined });
      }
    });
    if (token.current !== id) return;
    setThinking(false);
    if (!res.best) return;
    try {
      const mv = ch.move({
        from: res.best.slice(0, 2),
        to: res.best.slice(2, 4),
        promotion: res.best.length > 4 ? res.best[4] : undefined,
      });
      playSound(mv);
      sync();
      if (!checkEnd()) persist();
    } catch (e) {
      console.error("engine produced an illegal move", res.best, e);
    }
  }, [engine, level, sync, checkEnd, persist]);

  // start / resume
  useEffect(() => {
    sfx.start();
    const ch = chessRef.current;
    if (!checkEnd() && ch.turn() !== playerColor) void runEngine();
    return () => {
      token.current++;
      void engine.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [moves.length]);

  // ── player input ───────────────────────────────────────────
  const commitMove = (from: Square, to: Square, promotion?: string) => {
    const ch = chessRef.current;
    try {
      const mv = ch.move({ from, to, promotion });
      setSelected(null);
      setHint(null);
      playSound(mv);
      sync();
      if (!checkEnd()) {
        persist();
        void runEngine();
      }
      return true;
    } catch {
      return false;
    }
  };

  const tryMove = (from: Square, to: Square): boolean => {
    if (!canMove) return false;
    const legal = c.moves({ square: from, verbose: true }).filter((m) => m.to === to);
    if (!legal.length) {
      if (from !== to) sfx.error();
      return false;
    }
    if (legal[0].promotion) {
      setPromo({ from, to });
      return false;
    }
    return commitMove(from, to);
  };

  const targets = useMemo(() => {
    if (!selected) return [] as Move[];
    return chessRef.current.moves({ square: selected, verbose: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, fen]);

  const onSquareClick = ({ square, piece }: { square: string; piece: { pieceType: string } | null }) => {
    if (!canMove) return;
    const sq = square as Square;
    if (selected && targets.some((m) => m.to === sq)) {
      tryMove(selected, sq);
      return;
    }
    if (piece && piece.pieceType[0] === playerColor) {
      sfx.select();
      setSelected(selected === sq ? null : sq);
    } else setSelected(null);
  };

  // ── actions ────────────────────────────────────────────────
  const undo = async () => {
    if (boss || thinking || moves.length === 0) return;
    token.current++;
    const ch = chessRef.current;
    ch.undo();
    while (ch.turn() !== playerColor && ch.history().length > 0) ch.undo();
    setOver(null);
    reported.current = false;
    setHint(null);
    setSelected(null);
    sync();
    persist();
    if (ch.turn() !== playerColor) void runEngine();
  };

  const getHint = async () => {
    if (boss || !canMove || hintBusy) return;
    setHintBusy(true);
    const fenNow = c.fen();
    const res = await engine.search(fenNow, HINT_LEVEL);
    setHintBusy(false);
    if (res.best && chessRef.current.fen() === fenNow) setHint({ from: res.best.slice(0, 2), to: res.best.slice(2, 4) });
  };

  const resign = () => {
    token.current++;
    void engine.stop();
    setThinking(false);
    setConfirmResign(false);
    finish("l", "resigned");
  };

  // ── derived view data ──────────────────────────────────────
  const squareStyles = useMemo(() => {
    const s: Record<string, React.CSSProperties> = {};
    const add = (sq: string, st: React.CSSProperties) => (s[sq] = { ...(s[sq] ?? {}), ...st });
    if (lastMove) {
      add(lastMove.from, { backgroundColor: "rgba(224,179,74,0.32)" });
      add(lastMove.to, { backgroundColor: "rgba(224,179,74,0.5)" });
    }
    if (c.inCheck()) {
      for (const row of c.board())
        for (const p of row)
          if (p && p.type === "k" && p.color === c.turn())
            add(p.square, { backgroundImage: "radial-gradient(circle, rgba(255,40,60,0.95) 0%, rgba(255,40,60,0.55) 40%, transparent 72%)" });
    }
    if (selected) add(selected, { backgroundColor: "rgba(255,255,255,0.38)" });
    for (const m of targets) {
      add(m.to, {
        backgroundImage: m.captured
          ? "radial-gradient(circle, transparent 58%, rgba(10,20,35,0.42) 60%)"
          : "radial-gradient(circle, rgba(10,20,35,0.38) 21%, transparent 23%)",
        cursor: "pointer",
      });
    }
    return s;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastMove, selected, targets, fen]);

  const mat = useMemo(() => material(fen), [fen]);
  const pairs = useMemo(() => {
    const out: { n: number; w: string; b?: string }[] = [];
    for (let i = 0; i < moves.length; i += 2) out.push({ n: i / 2 + 1, w: moves[i].san, b: moves[i + 1]?.san });
    return out;
  }, [moves]);

  const share = whiteShare(evalW);
  const engineColor: Side = playerColor === "w" ? "b" : "w";
  const topIsEngine = orientation === (playerColor === "w" ? "white" : "black");

  const PlayerCard = ({ isEngine }: { isEngine: boolean }) => {
    const color: Side = isEngine ? engineColor : playerColor;
    const captured = color === "w" ? mat.byWhite : mat.byBlack;
    const adv = color === "w" ? mat.diff : -mat.diff;
    return (
      <div className={`player-card ${isEngine && thinking ? "player-card-thinking" : ""} ${boss && isEngine ? "player-card-boss" : ""}`}>
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-slate-700/70 to-slate-900/80 ring-1 ring-white/15">
          <PieceSvg type={isEngine ? "r" : "k"} color={color} size={36} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-bold text-white">
              {isEngine ? (boss ? "UNBEATEN" : `${t("engine")} · ${t(level.key as TKey)}`) : t("you")}
            </span>
            {isEngine && (
              <span className="text-[10px] text-sky-300/80" dir="ltr">
                {level.elo ? `≈${level.elo}` : "∞"}
              </span>
            )}
          </div>
          <div className="flex h-5 items-center gap-1 text-slate-300" dir="ltr">
            <span className="flex items-center">
              {captured.map((k, i) => (
                <span key={i} className="-me-1.5 inline-block">
                  <PieceSvg type={k as PieceType} color={color === "w" ? "b" : "w"} size={19} />
                </span>
              ))}
            </span>
            {adv > 0 && <span className="ms-2 text-[11px] font-bold text-amber-300">+{adv}</span>}
          </div>
        </div>
        {isEngine && thinking && (
          <div className="flex items-center gap-2 text-xs text-sky-300">
            <span className="think-dots"><i /><i /><i /></span>
            <span dir="ltr">{info ? `d${info.depth}` : t("thinking")}</span>
          </div>
        )}
        {!isEngine && canMove && <span className="text-[11px] font-bold text-emerald-300">{t("yourTurn")}</span>}
      </div>
    );
  };

  const btn = "ctl-btn";

  if (reviewing) {
    return <ReviewView t={t} lang={lang} engine={engine} pgn={c.pgn()} level={level} playerColor={playerColor} theme={theme} onClose={() => setReviewing(false)} />;
  }

  return (
    <div className={`relative min-h-full w-full ${boss ? "theme-boss" : ""}`}>
      <div className="menu-bg" aria-hidden />
      <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-col gap-3 px-3 pb-6 pt-3 sm:px-6">
        {/* header */}
        <div className="flex items-center justify-between gap-2">
          <button onClick={onExit} className="icon-btn" aria-label={t("menu")}>
            <IconBack rtl={lang === "ar"} />
          </button>
          <div className="flex items-center gap-2">
            <CrescentMark size={20} className="text-amber-300" />
            <Wordmark className="text-sm text-white" />
          </div>
          <div className="flex items-center gap-2 text-[11px]">
            <UpdateBadge t={t} update={update} />
            <button onClick={toggleSound} className="icon-btn" aria-label={t("sound")}>
              {sound ? <IconSoundOn /> : <IconSoundOff />}
            </button>
          </div>
        </div>

        <div className="flex flex-col items-center gap-4 lg:flex-row lg:items-start lg:justify-center">
          {/* board column */}
          <div className="flex w-full flex-col gap-2" style={{ maxWidth: "min(100%, calc(100dvh - 210px))", minWidth: 260 }}>
            <PlayerCard isEngine={topIsEngine} />
            <div className="flex items-stretch gap-2" dir="ltr">
              <div className="eval-bar" title={t("eval")}>
                <div className={`flex h-full w-full ${orientation === "white" ? "flex-col-reverse" : "flex-col"}`}>
                  <div className="eval-white" style={{ height: `${share}%` }} />
                  <div className="flex-1 bg-slate-900" />
                </div>
                <span className={`eval-label ${share >= 50 ? (orientation === "white" ? "bottom-1 text-slate-900" : "top-1 text-slate-900") : orientation === "white" ? "top-1 text-white" : "bottom-1 text-white"}`}>
                  {formatEval(evalW)}
                </span>
              </div>
              <div className={`board-frame flex-1 ${boss ? "board-frame-boss" : ""}`}>
                <Chessboard
                  options={{
                    id: "unbeaten-board",
                    position: fen,
                    boardOrientation: orientation,
                    allowDragging: canMove,
                    canDragPiece: ({ piece }) => canMove && piece.pieceType[0] === playerColor,
                    onPieceDrop: ({ sourceSquare, targetSquare }) => (targetSquare ? tryMove(sourceSquare as Square, targetSquare as Square) : false),
                    onSquareClick,
                    squareStyles,
                    arrows: hint ? [{ startSquare: hint.from, endSquare: hint.to, color: "rgba(60,220,140,0.85)" }] : [],
                    allowDrawingArrows: false,
                    animationDurationInMs: 220,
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
            <PlayerCard isEngine={!topIsEngine} />
          </div>

          {/* side panel */}
          <aside className="flex w-full flex-col gap-3 lg:w-[340px]">
            <div className="panel">
              <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-[0.2em] text-slate-400">
                <span>{t("moves")}</span>
                <span dir="ltr" className="text-slate-500">
                  {info ? `${t("depth")} ${info.depth}${info.nps ? ` · ${(info.nps / 1000).toFixed(0)}k nps` : ""}` : "Stockfish 19"}
                </span>
              </div>
              <div ref={listRef} className="h-40 overflow-y-auto pe-1 lg:h-72" dir="ltr">
                {pairs.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">{t("noMoves")}</p>
                ) : (
                  pairs.map((p) => (
                    <div key={p.n} className="move-row">
                      <span className="text-slate-500">{p.n}.</span>
                      <span className={lastMove && moves[moves.length - 1].san === p.w && !p.b ? "move-last" : ""}>{p.w}</span>
                      <span className={lastMove && moves[moves.length - 1].san === p.b ? "move-last" : ""}>{p.b ?? ""}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {boss && <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-center text-[11px] font-semibold text-red-200">⚠ {t("lv9warn")}</div>}

            {over && moves.length > 0 && (
              <button className="ghost-btn ghost-btn-gold" onClick={() => setReviewing(true)}>
                <IconChart /> {t("review")}
              </button>
            )}

            <div className="grid grid-cols-3 gap-2">
              <button className={btn} onClick={undo} disabled={boss || thinking || moves.length === 0}>
                <IconUndo size={16} /> <span>{t("undo")}</span>
              </button>
              <button className={btn} onClick={getHint} disabled={boss || !canMove || hintBusy}>
                <IconBulb size={16} /> <span>{hintBusy ? "…" : t("hint")}</span>
              </button>
              <button className={btn} onClick={() => setOrientation(orientation === "white" ? "black" : "white")}>
                <IconFlip size={16} /> <span>{t("flip")}</span>
              </button>
              <button className={`${btn} ${over ? "" : "hover:!border-red-500/50"}`} onClick={() => setConfirmResign(true)} disabled={!!over}>
                <IconFlag size={16} /> <span>{t("resign")}</span>
              </button>
              <button className={btn} onClick={onRematch}>
                <IconRefresh size={16} /> <span>{t("newGame")}</span>
              </button>
              <button className={btn} onClick={onExit}>
                <IconHome size={16} /> <span>{t("menu")}</span>
              </button>
            </div>
          </aside>
        </div>
      </div>

      {/* promotion */}
      {promo && (
        <div className="overlay" onClick={() => setPromo(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <p className="mb-4 text-center text-sm font-bold text-slate-200">{t("promote")}</p>
            <div className="flex justify-center gap-3">
              {(["q", "r", "b", "n"] as const).map((p) => (
                <button
                  key={p}
                  className="promo-btn"
                  onClick={() => {
                    const { from, to } = promo;
                    setPromo(null);
                    commitMove(from, to, p);
                  }}
                >
                  <PieceSvg type={p} color={playerColor} size={58} />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* resign confirm */}
      {confirmResign && (
        <div className="overlay" onClick={() => setConfirmResign(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <p className="mb-5 text-center text-base font-bold text-white">{t("confirmResign")}</p>
            <div className="grid grid-cols-2 gap-3">
              <button className="ctl-btn !py-3" onClick={() => setConfirmResign(false)}>{t("no")}</button>
              <button className="ctl-btn ctl-btn-danger !py-3" onClick={resign}>{t("yes")}</button>
            </div>
          </div>
        </div>
      )}

      {/* game over */}
      {over && showOver && (
        <div className="overlay">
          <div className={`modal modal-result ${over.result === "w" ? "modal-win" : over.result === "l" ? "modal-lose" : ""}`}>
            <div className="mb-2 flex justify-center">
              <PieceSvg type="k" color={over.result === "l" ? "b" : "w"} size={84} />
            </div>
            <h3 className="text-center text-3xl font-black text-white">
              {over.result === "w" ? t("youWin") : over.result === "l" ? t("youLose") : t("drawn")}
            </h3>
            <p className="mt-1 text-center text-sm text-slate-300">{t(over.reason)}</p>
            {boss && (
              <p className="mt-3 text-center text-sm font-bold text-red-200">{over.result === "w" ? t("unbeatenWin") : t("unbeatenLose")}</p>
            )}
            <div className="mt-6 grid gap-2">
              <button className="play-btn !py-3 !text-base" onClick={onRematch}>
                <IconRefresh size={18} className="me-2" /> {t("rematch")}
              </button>
              {moves.length > 0 && (
                <button className="ghost-btn ghost-btn-gold" onClick={() => setReviewing(true)}>
                  <IconChart /> {t("review")}
                </button>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button className="ctl-btn !py-3" onClick={() => setShowOver(false)}>{t("close")}</button>
                <button className="ctl-btn !py-3" onClick={onExit}>
                  <IconHome size={16} /> {t("menu")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
