import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess, type Move, type Square } from "chess.js";
import { Chessboard } from "react-chessboard";
import type { Engine } from "../engine/engine";
import { LEVELS } from "../engine/levels";
import type { Lang, TKey } from "../lib/i18n";
import { BOARD_THEMES, type BoardTheme, type Side } from "../lib/storage";
import { sfx } from "../lib/sound";
import type { Link } from "../online/net";
import { IconBack, IconChart, IconFlag, IconFlip, IconHome, IconRefresh, IconSoundOff, IconSoundOn } from "./Icons";
import { RookMark, Wordmark } from "./Logo";
import { CUSTOM_PIECES, PieceSvg, type PieceType } from "./Pieces";
import { ReviewView } from "./ReviewView";
import { material } from "./GameView";

interface Props {
  t: (k: TKey) => string;
  lang: Lang;
  engine: Engine;
  link: Link;
  sound: boolean;
  theme: BoardTheme;
  toggleSound: () => void;
  onExit: () => void;
}

type Over = { result: "w" | "d" | "l"; reason: TKey } | null;

/**
 * Host-authoritative P2P match. The host (the side that opened the connection) picks the colours and is the
 * source of truth: if the two boards ever disagree, the host's game is sent to the guest ("sync").
 * Both sides validate every move with chess.js, so an illegal move can never be applied.
 */
export function OnlineGame({ t, lang, engine, link, sound, theme, toggleSound, onExit }: Props) {
  const chessRef = useRef(new Chess());
  const [myColor, setMyColor] = useState<Side | null>(null);
  const colorRef = useRef<Side | null>(null);
  const [fen, setFen] = useState(chessRef.current.fen());
  const [moves, setMoves] = useState<Move[]>([]);
  const [selected, setSelected] = useState<Square | null>(null);
  const [promo, setPromo] = useState<{ from: Square; to: Square } | null>(null);
  const [over, setOver] = useState<Over>(null);
  const overRef = useRef<Over>(null);
  const [showOver, setShowOver] = useState(true);
  const [confirmResign, setConfirmResign] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [orientation, setOrientation] = useState<"white" | "black">("white");
  const [rematchMine, setRematchMine] = useState(false);
  const [rematchOpp, setRematchOpp] = useState(false);
  const rematchRef = useRef({ mine: false, opp: false });
  const colors = BOARD_THEMES[theme];
  const c = chessRef.current;
  const lastMove = moves.length ? moves[moves.length - 1] : null;
  const oppName = link.peer.name;

  const sync = useCallback(() => {
    setFen(chessRef.current.fen());
    setMoves(chessRef.current.history({ verbose: true }));
  }, []);

  const finish = useCallback((result: "w" | "d" | "l", reason: TKey) => {
    if (overRef.current) return;
    overRef.current = { result, reason };
    setOver({ result, reason });
    setShowOver(true);
    if (result === "w") sfx.win();
    else if (result === "l") sfx.lose();
    else sfx.draw();
  }, []);

  const checkEnd = useCallback((): boolean => {
    const ch = chessRef.current;
    if (!ch.isGameOver()) return false;
    const me = colorRef.current;
    if (ch.isCheckmate()) finish(ch.turn() === me ? "l" : "w", "checkmate");
    else if (ch.isStalemate()) finish("d", "stalemate");
    else if (ch.isThreefoldRepetition()) finish("d", "repetition");
    else if (ch.isInsufficientMaterial()) finish("d", "insufficient");
    else finish("d", "fifty");
    return true;
  }, [finish]);

  const playSound = (mv: Move, theirs: boolean) => {
    if (mv.san.includes("+") || mv.san.includes("#")) {
      if (mv.captured) sfx.capture();
      else theirs ? sfx.opponent() : sfx.move();
      setTimeout(() => sfx.check(), 140);
    } else if (mv.promotion) sfx.promote();
    else if (mv.captured) sfx.capture();
    else if (mv.flags.includes("k") || mv.flags.includes("q")) sfx.castle();
    else theirs ? sfx.opponent() : sfx.move();
  };

  const begin = useCallback(
    (color: Side) => {
      chessRef.current = new Chess();
      colorRef.current = color;
      overRef.current = null;
      rematchRef.current = { mine: false, opp: false };
      setMyColor(color);
      setOrientation(color === "w" ? "white" : "black");
      setOver(null);
      setSelected(null);
      setPromo(null);
      setRematchMine(false);
      setRematchOpp(false);
      setConfirmResign(false);
      setReviewing(false);
      sync();
      sfx.start();
    },
    [sync],
  );

  /** host only: start (or restart) the match, guest gets the opposite colour */
  const hostStart = useCallback(
    (hostColor: Side) => {
      begin(hostColor);
      link.send({ t: "start", color: hostColor === "w" ? "b" : "w" });
    },
    [begin, link],
  );

  // ── network ───────────────────────────────────────────────
  useEffect(() => {
    const onMsg = (m: any) => {
      const ch = chessRef.current;
      const me = colorRef.current;
      switch (m.t) {
        case "start": {
          if (!link.isHost && (m.color === "w" || m.color === "b")) begin(m.color);
          break;
        }
        case "move": {
          if (!me || overRef.current) return;
          const opp: Side = me === "w" ? "b" : "w";
          if (ch.turn() !== opp || m.ply !== ch.history().length + 1) {
            if (link.isHost) link.send({ t: "sync", pgn: ch.pgn() });
            else link.send({ t: "needSync" });
            return;
          }
          try {
            const mv = ch.move({ from: m.from, to: m.to, promotion: m.promotion });
            setSelected(null);
            playSound(mv, true);
            sync();
            checkEnd();
          } catch {
            if (link.isHost) link.send({ t: "sync", pgn: ch.pgn() });
            else link.send({ t: "needSync" });
          }
          break;
        }
        case "needSync": {
          if (link.isHost) link.send({ t: "sync", pgn: ch.pgn() });
          break;
        }
        case "sync": {
          if (link.isHost || typeof m.pgn !== "string") return;
          try {
            const n = new Chess();
            if (m.pgn) n.loadPgn(m.pgn);
            chessRef.current = n;
            sync();
            checkEnd();
          } catch {
            /* ignore corrupt sync */
          }
          break;
        }
        case "resign": {
          finish("w", "opponentResigned");
          break;
        }
        case "rematch": {
          rematchRef.current.opp = true;
          setRematchOpp(true);
          if (link.isHost && rematchRef.current.mine) hostStart(colorRef.current === "w" ? "b" : "w");
          break;
        }
        case "bye": {
          finish("w", "opponentLeft");
          break;
        }
      }
    };
    link.onMessage = onMsg;
    const off = link.onClose(() => finish("w", "opponentLeft"));
    if (link.isHost) hostStart(Math.random() < 0.5 ? "w" : "b");
    return () => {
      link.onMessage = null;
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link]);

  // ── input ─────────────────────────────────────────────────
  const canMove = !!myColor && !over && !promo && c.turn() === myColor && link.alive;

  const commitMove = (from: Square, to: Square, promotion?: string) => {
    const ch = chessRef.current;
    try {
      const mv = ch.move({ from, to, promotion });
      setSelected(null);
      playSound(mv, false);
      sync();
      link.send({ t: "move", from, to, promotion, ply: ch.history().length });
      checkEnd();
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
    if (piece && piece.pieceType[0] === myColor) {
      sfx.select();
      setSelected(selected === sq ? null : sq);
    } else setSelected(null);
  };

  const resign = () => {
    setConfirmResign(false);
    link.send({ t: "resign" });
    finish("l", "resigned");
  };

  const askRematch = () => {
    rematchRef.current.mine = true;
    setRematchMine(true);
    link.send({ t: "rematch" });
    if (link.isHost && rematchRef.current.opp) hostStart(colorRef.current === "w" ? "b" : "w");
  };

  const squareStyles = useMemo(() => {
    const s: Record<string, React.CSSProperties> = {};
    const add = (sq: string, st: React.CSSProperties) => (s[sq] = { ...(s[sq] ?? {}), ...st });
    if (lastMove) {
      add(lastMove.from, { backgroundColor: "rgba(124,196,216,0.30)" });
      add(lastMove.to, { backgroundColor: "rgba(124,196,216,0.48)" });
    }
    if (c.inCheck()) {
      for (const row of c.board())
        for (const p of row)
          if (p && p.type === "k" && p.color === c.turn())
            add(p.square, { backgroundImage: "radial-gradient(circle, rgba(255,40,60,0.95) 0%, rgba(255,40,60,0.55) 40%, transparent 72%)" });
    }
    if (selected) add(selected, { backgroundColor: "rgba(255,255,255,0.38)" });
    for (const m of targets)
      add(m.to, {
        backgroundImage: m.captured ? "radial-gradient(circle, transparent 58%, rgba(10,20,35,0.42) 60%)" : "radial-gradient(circle, rgba(10,20,35,0.38) 21%, transparent 23%)",
        cursor: "pointer",
      });
    return s;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastMove, selected, targets, fen]);

  const mat = useMemo(() => material(fen), [fen]);

  if (!myColor) {
    return (
      <div className="relative flex h-full w-full items-center justify-center">
        <div className="menu-bg" aria-hidden />
        <div className="relative z-10 flex flex-col items-center gap-4 text-slate-200">
          <span className="think-dots"><i /><i /><i /></span>
          <p className="text-sm font-semibold">{t("waitingStart")}</p>
          <button className="ghost-btn" onClick={onExit}>{t("cancel")}</button>
        </div>
      </div>
    );
  }

  if (reviewing) {
    return <ReviewView t={t} lang={lang} engine={engine} pgn={c.pgn()} level={LEVELS[5]} playerColor={myColor} theme={theme} onClose={() => setReviewing(false)} />;
  }

  const oppColor: Side = myColor === "w" ? "b" : "w";
  const myTurn = c.turn() === myColor && !over;
  const topIsOpp = orientation === (myColor === "w" ? "white" : "black");

  const Card = ({ isOpp }: { isOpp: boolean }) => {
    const color: Side = isOpp ? oppColor : myColor;
    const captured = color === "w" ? mat.byWhite : mat.byBlack;
    const adv = color === "w" ? mat.diff : -mat.diff;
    const turnNow = !over && (isOpp ? c.turn() === oppColor : myTurn);
    return (
      <div className={`player-card ${turnNow ? "player-card-thinking" : ""}`}>
        <div className="pc-avatar flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-slate-700/70 to-slate-900/80 ring-1 ring-white/15">
          <PieceSvg type={isOpp ? "r" : "k"} color={color} size={30} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-[13px] font-bold text-white">{isOpp ? oppName : t("you")}</span>
            {((isOpp && !link.isHost) || (!isOpp && link.isHost)) && <span className="text-[10px] text-sky-300/80">{t("host")}</span>}
            {isOpp && <span className="text-[10px] text-emerald-300/80">· {link.via === "lan" ? t("viaLan") : t("viaServer")}</span>}
          </div>
          <div className="flex h-4 items-center gap-1 text-slate-300" dir="ltr">
            <span className="flex items-center">
              {captured.map((k, i) => (
                <span key={i} className="-me-1.5 inline-block">
                  <PieceSvg type={k as PieceType} color={color === "w" ? "b" : "w"} size={16} />
                </span>
              ))}
            </span>
            {adv > 0 && <span className="ms-2 text-[11px] font-bold text-sky-300">+{adv}</span>}
          </div>
        </div>
        {!isOpp && myTurn && <span className="text-[11px] font-bold text-emerald-300">{t("yourTurn")}</span>}
      </div>
    );
  };

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div className="menu-bg" aria-hidden />
      <div className="relative z-10 mx-auto flex h-full w-full max-w-6xl flex-col gap-2 px-3 py-2 sm:px-6">
        <div className="flex shrink-0 items-center justify-between gap-2">
          <button onClick={onExit} className="icon-btn" aria-label={t("menu")}>
            <IconBack rtl={lang === "ar"} />
          </button>
          <div className="flex items-center gap-2">
            <RookMark size={16} className="text-sky-300" />
            <Wordmark className="text-sm text-white" />
          </div>
          <button onClick={toggleSound} className="icon-btn" aria-label={t("sound")}>
            {sound ? <IconSoundOn /> : <IconSoundOff />}
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 landscape:flex-row landscape:gap-6">
          <div className="board-col flex shrink-0 flex-col gap-1.5 landscape:shrink">
            <Card isOpp={topIsOpp} />
            <div className="board-frame" dir="ltr">
              <Chessboard
                options={{
                  id: "unbeaten-online-board",
                  position: fen,
                  boardOrientation: orientation,
                  allowDragging: canMove,
                  canDragPiece: ({ piece }) => canMove && piece.pieceType[0] === myColor,
                  onPieceDrop: ({ sourceSquare, targetSquare }) => (targetSquare ? tryMove(sourceSquare as Square, targetSquare as Square) : false),
                  onSquareClick,
                  squareStyles,
                  allowDrawingArrows: false,
                  animationDurationInMs: 220,
                  pieces: CUSTOM_PIECES,
                  showNotation: false,
                  darkSquareStyle: { backgroundColor: colors.dark },
                  lightSquareStyle: { backgroundColor: colors.light },
                  boardStyle: { borderRadius: 8, overflow: "hidden" },
                }}
              />
            </div>
            <Card isOpp={!topIsOpp} />
          </div>

          <aside className="side-col flex shrink-0 flex-col gap-2">
            {over && moves.length > 0 && (
              <button className="ghost-btn ghost-btn-accent !py-2" onClick={() => setReviewing(true)}>
                <IconChart /> {t("review")}
              </button>
            )}
            <div className="grid grid-cols-3 gap-1.5 landscape:grid-cols-1 landscape:gap-2">
              <button className="ctl-btn ctl-btn-row" onClick={() => setOrientation(orientation === "white" ? "black" : "white")}>
                <IconFlip size={16} /> <span>{t("flip")}</span>
              </button>
              <button className="ctl-btn ctl-btn-row hover:!border-rose-300/50" onClick={() => setConfirmResign(true)} disabled={!!over}>
                <IconFlag size={16} /> <span>{t("resign")}</span>
              </button>
              <button className="ctl-btn ctl-btn-row" onClick={onExit}>
                <IconHome size={16} /> <span>{t("menu")}</span>
              </button>
            </div>
          </aside>
        </div>
      </div>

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
                  <PieceSvg type={p} color={myColor} size={58} />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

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

      {over && showOver && (
        <div className="overlay">
          <div className={`modal modal-result ${over.result === "w" ? "modal-win" : over.result === "l" ? "modal-lose" : ""}`}>
            <div className="mb-2 flex justify-center">
              <PieceSvg type="k" color={over.result === "l" ? "b" : "w"} size={84} />
            </div>
            <h3 className="text-center text-3xl font-black text-white">{over.result === "w" ? t("youWin") : over.result === "l" ? t("youLose") : t("drawn")}</h3>
            <p className="mt-1 text-center text-sm text-slate-300">{t(over.reason)}</p>
            <div className="mt-6 grid gap-2">
              {link.alive && (
                <button className="play-btn !py-3 !text-base" onClick={askRematch} disabled={rematchMine}>
                  <IconRefresh size={18} className="me-2" /> {rematchMine ? t("rematchWait") : rematchOpp ? t("rematchOpp") : t("rematchAsk")}
                </button>
              )}
              {moves.length > 0 && (
                <button className="ghost-btn ghost-btn-accent" onClick={() => setReviewing(true)}>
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
