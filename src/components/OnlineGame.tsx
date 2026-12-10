import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess, type Move, type Square } from "chess.js";
import { Chessboard } from "react-chessboard";
import type { Engine } from "../engine/engine";
import { LEVELS } from "../engine/levels";
import type { Lang, TKey } from "../lib/i18n";
import { recordMatch } from "../lib/achievements";
import { BOARD_THEMES, START_ELO, applyRated, loadRating, savePending, type BoardTheme, type Rating, type Side } from "../lib/storage";
import { sfx } from "../lib/sound";
import type { CloseWhy, Link } from "../online/net";
import { IconBack, IconChart, IconFlag, IconFlip, IconHome, IconRefresh, IconSoundOff, IconSoundOn } from "./Icons";
import { RookMark, Wordmark } from "./Logo";
import { CUSTOM_PIECES, PieceSvg, type PieceType } from "./Pieces";
import { ReviewView } from "./ReviewView";
import { Avatar } from "./Avatar";
import { addFriend, myPublicProfile, readPublicProfile, refreshFriend, useProfile, type PublicProfile } from "../lib/profile";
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
  /** the rating of this phone changed (rated match finished) */
  onRating?: (r: Rating) => void;
}

/** result "x" = the match could not be finished (connection lost) */
type Over = { result: "w" | "d" | "l" | "x"; reason: TKey } | null;

/** Time control: every player has 15 minutes for the whole game. Whoever runs out of time loses. */
export const CLOCK_MS = 15 * 60 * 1000;
/** how long we wait for the opponent's own "timeout" message before we claim the win from our own copy of his clock */
const GRACE_MS = 3_000;
const LOW_MS = 30_000;
/** a gap longer than this between two clock ticks means this phone was asleep / in the background */
const FROZEN_MS = 2_000;

type Clocks = { w: number; b: number };

const fmtClock = (ms: number) => {
  if (ms < 10_000) return `0:0${(Math.max(0, ms) / 1000).toFixed(1)}`;
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * One player's clock. It reads the live values from refs and repaints on its own timer, so the board
 * (and a piece being dragged) is never re-rendered just because a second went by.
 */
function Clock({ side, clocks, lastTick, running }: { side: Side; clocks: { current: Clocks }; lastTick: { current: number }; running: boolean }) {
  const [, force] = useState(0);
  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 100);
    return () => clearInterval(id);
  }, []);
  const ms = clocks.current[side] - (running ? Date.now() - lastTick.current : 0);
  const cls = ms <= 0 ? "clock-out" : running ? (ms < LOW_MS ? "clock-low" : "clock-run") : "";
  return (
    <div className={`clock ${cls}`} dir="ltr" role="timer" aria-label={fmtClock(ms)}>
      {fmtClock(ms)}
    </div>
  );
}

/**
 * Host-authoritative P2P match. The host (the side that opened the connection) picks the colours and is the
 * source of truth: if the two boards ever disagree, the host's game is sent to the guest ("sync").
 * Both sides validate every move with chess.js, so an illegal move can never be applied.
 */
export function OnlineGame({ t, lang, engine, link, sound, theme, toggleSound, onExit, onRating }: Props) {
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
  const [, presence] = useState(0); // repaint when a side loses / regains its connection
  const profile = useProfile();
  const [oppProfile, setOppProfile] = useState<PublicProfile | null>(null);
  const profileSent = useRef(false);
  const [myElo, setMyElo] = useState(() => loadRating().elo);
  const [ratingInfo, setRatingInfo] = useState<{ elo: number; delta: number } | null>(null);
  const oppElo = link.peer.elo ?? START_ELO;
  const [confirmResign, setConfirmResign] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [orientation, setOrientation] = useState<"white" | "black">("white");
  const [rematchMine, setRematchMine] = useState(false);
  const [rematchOpp, setRematchOpp] = useState(false);
  const rematchRef = useRef({ mine: false, opp: false });
  // chess clocks (ms left per side). `base` = value when that side's current turn began, `lastTick` = last time we charged the running clock
  const clockRef = useRef<Clocks>({ w: CLOCK_MS, b: CLOCK_MS });
  const baseRef = useRef<Clocks>({ w: CLOCK_MS, b: CLOCK_MS });
  const lastTickRef = useRef(Date.now());
  const gameStartRef = useRef(Date.now());
  const colors = BOARD_THEMES[theme];
  const c = chessRef.current;
  const lastMove = moves.length ? moves[moves.length - 1] : null;
  const oppName = oppProfile?.name ?? link.peer.name;
  const oppIsFriend = !!oppProfile && profile.friends.some((f) => f.id === oppProfile.id);

  const sync = useCallback(() => {
    setFen(chessRef.current.fen());
    setMoves(chessRef.current.history({ verbose: true }));
    // a rated game counts once two moves are played; if the app is killed after that it is settled as a loss
    if (link.ranked && !overRef.current && chessRef.current.history().length >= 2) savePending({ oppElo: link.peer.elo ?? START_ELO, counted: true });
  }, [link]);

  /** rated match over: change my rating (ELO) once, only if at least 2 moves were played */
  const rate = useCallback(
    (result: "w" | "d" | "l") => {
      if (!link.ranked) return;
      savePending(null);
      if (chessRef.current.history().length < 2) return;
      const { rating, delta } = applyRated(link.peer.elo ?? START_ELO, result);
      setMyElo(rating.elo);
      setRatingInfo({ elo: rating.elo, delta });
      onRating?.(rating);
    },
    [link, onRating],
  );

  const finish = useCallback(
    (result: "w" | "d" | "l" | "x", reason: TKey) => {
      if (overRef.current) return;
      overRef.current = { result, reason };
      setOver({ result, reason });
      setShowOver(true);
      if (result === "w") sfx.win();
      else if (result === "l") sfx.lose();
      else sfx.draw();
      // my own connection could not be restored → counts as my loss in a rated match
      rate(result === "x" ? "l" : result);
      // achievements + statistics (same rule as the rating: at least 2 moves were played)
      const ch = chessRef.current;
      const me = colorRef.current;
      if (me && ch.history().length >= 2) {
        recordMatch({ mode: "online", result: result === "x" ? "l" : result, reason, color: me, pgn: ch.pgn(), seconds: (Date.now() - gameStartRef.current) / 1000 });
      }
    },
    [rate],
  );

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

  /** charge the time that passed to the side that is on move; ends the game when a clock runs out */
  const tick = useCallback(() => {
    const now = Date.now();
    const dt = now - lastTickRef.current;
    lastTickRef.current = now;
    const me = colorRef.current;
    if (!me || overRef.current || dt <= 0) return;
    const turn = chessRef.current.turn();
    const cl = clockRef.current;
    if (turn === me) {
      cl[me] -= dt;
      if (cl[me] <= 0) {
        cl[me] = 0;
        link.send({ t: "timeout" }); // tell the opponent right away
        finish("l", "timeout");
      }
    } else if (dt <= FROZEN_MS && !link.selfAway) {
      // (when MY phone was frozen in the background the gap is not charged to him: his own move message carries his real time)
      cl[turn] -= dt;
      if (cl[turn] <= -GRACE_MS) {
        // his own message never came (lag?) – our copy of his clock says it is over
        cl[turn] = 0;
        finish("w", "opponentTimeout");
      }
    }
  }, [finish, link]);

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
      clockRef.current.w = clockRef.current.b = CLOCK_MS;
      baseRef.current.w = baseRef.current.b = CLOCK_MS;
      lastTickRef.current = Date.now();
      gameStartRef.current = Date.now();
      rematchRef.current = { mine: false, opp: false };
      setRatingInfo(null);
      if (link.ranked) savePending({ oppElo: link.peer.elo ?? START_ELO, counted: false });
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
    [sync, link],
  );

  /** host only: start (or restart) the match, guest gets the opposite colour */
  const hostStart = useCallback(
    (hostColor: Side) => {
      begin(hostColor);
      link.send({ t: "start", color: hostColor === "w" ? "b" : "w" });
    },
    [begin, link],
  );

  // ── clocks ────────────────────────────────────────────────
  useEffect(() => {
    const id = setInterval(tick, 200);
    // phones freeze timers in the background: catch up as soon as the game is visible again
    const wake = () => tick();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
    };
  }, [tick]);

  // ── network ───────────────────────────────────────────────
  useEffect(() => {
    const onMsg = (m: any) => {
      const ch = chessRef.current;
      const me = colorRef.current;
      switch (m.t) {
        case "profile": {
          // the opponent's name + picture (validated: only small JPEG data-URLs are accepted)
          const p = readPublicProfile(m);
          if (!p) break;
          setOppProfile(p);
          refreshFriend(p.id, p.name, p.avatar);
          if (!profileSent.current) {
            profileSent.current = true;
            link.send(myPublicProfile());
          }
          break;
        }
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
            tick(); // charge his thinking time before the turn changes
            if (overRef.current) return;
            const mv = ch.move({ from: m.from, to: m.to, promotion: m.promotion });
            // his own clock is the reference for his time (it can only go down, never above what he had when his turn began)
            const cl = clockRef.current;
            if (typeof m.ms === "number" && Number.isFinite(m.ms)) cl[opp] = Math.min(Math.max(0, m.ms), baseRef.current[opp]);
            baseRef.current[opp] = cl[opp];
            lastTickRef.current = Date.now();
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
        case "state": {
          // after a reconnection both sides compare their games: the longer one (that continues mine) wins
          if (typeof m.pgn !== "string") return;
          try {
            const n = new Chess();
            if (m.pgn) n.loadPgn(m.pgn);
            const mine = chessRef.current.history();
            const theirs = n.history();
            if (theirs.length > mine.length && mine.every((mv, i) => mv === theirs[i])) {
              chessRef.current = n;
              sync();
              checkEnd();
            }
          } catch {
            /* ignore */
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
        case "timeout": {
          // the opponent's clock reached zero on his own device
          if (me) finish("w", "opponentTimeout");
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
    // "peerLeft" = the server confirmed that the opponent is really gone (not just a short drop) → I win.
    // Anything else = I could not keep the connection → the match is simply interrupted.
    const off = link.onClose((why: CloseWhy) => (why === "peerLeft" ? finish("w", "opponentLeft") : finish("x", "connectionLost")));
    const offState = link.onState(() => {
      presence((n) => n + 1);
      // both sides are connected again: compare games so no move is lost
      if (!link.selfAway && !link.peerAway) link.send({ t: "state", pgn: chessRef.current.pgn() });
    });
    link.send(myPublicProfile()); // introduce myself (name + picture)
    if (link.isHost) hostStart(Math.random() < 0.5 ? "w" : "b");
    return () => {
      link.onMessage = null;
      off();
      offState();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link]);

  // ── input ─────────────────────────────────────────────────
  const canMove = !!myColor && !over && !promo && c.turn() === myColor && link.alive;

  const commitMove = (from: Square, to: Square, promotion?: string) => {
    const ch = chessRef.current;
    tick(); // charge my thinking time before the turn changes (may end the game if my time is up)
    if (overRef.current) return false;
    try {
      const mv = ch.move({ from, to, promotion });
      const me = colorRef.current as Side;
      const cl = clockRef.current;
      baseRef.current[me] = cl[me];
      lastTickRef.current = Date.now();
      setSelected(null);
      playSound(mv, false);
      sync();
      link.send({ t: "move", from, to, promotion, ply: ch.history().length, ms: Math.max(0, Math.round(cl[me])) });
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

  /** leaving a running rated match counts as a loss (like resigning) */
  const leave = () => {
    const running = !overRef.current && !!colorRef.current && chessRef.current.history().length >= 2;
    if (running && colorRef.current) recordMatch({ mode: "online", result: "l", reason: "resigned", color: colorRef.current, pgn: chessRef.current.pgn() });
    if (link.ranked && !overRef.current) {
      if (chessRef.current.history().length >= 2) {
        const { rating } = applyRated(link.peer.elo ?? START_ELO, "l");
        onRating?.(rating);
      }
      savePending(null);
    }
    onExit();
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
          <button className="ghost-btn" onClick={leave}>{t("cancel")}</button>
        </div>
      </div>
    );
  }

  if (reviewing) {
    return <ReviewView t={t} lang={lang} engine={engine} pgn={c.pgn()} level={LEVELS[5]} playerColor={myColor} theme={theme} opponentName={oppName} onClose={() => setReviewing(false)} />;
  }

  const oppColor: Side = myColor === "w" ? "b" : "w";
  const myTurn = c.turn() === myColor && !over;
  const topIsOpp = orientation === (myColor === "w" ? "white" : "black");

  const Card = ({ isOpp }: { isOpp: boolean }) => {
    const color: Side = isOpp ? oppColor : myColor;
    const captured = color === "w" ? mat.byWhite : mat.byBlack;
    const adv = color === "w" ? mat.diff : -mat.diff;
    const turnNow = !over && (isOpp ? c.turn() === oppColor : myTurn);
    const side: Side = isOpp ? oppColor : myColor;
    return (
      <div className={`player-card ${turnNow ? "player-card-thinking" : ""}`}>
        <Avatar src={isOpp ? oppProfile?.avatar : profile.avatar} size={36} className="pc-avatar" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-[13px] font-bold text-white">{isOpp ? oppName : profile.name}</span>
            {link.ranked && (
              <span className="text-[10px] font-bold text-amber-200/80" dir="ltr">
                {isOpp ? oppElo : myElo}
              </span>
            )}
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
        <Clock side={side} clocks={clockRef} lastTick={lastTickRef} running={turnNow} />
      </div>
    );
  };

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div className="menu-bg" aria-hidden />
      <div className="relative z-10 mx-auto flex h-full w-full max-w-6xl flex-col gap-2 px-3 py-2 sm:px-6">
        <div className="flex shrink-0 items-center justify-between gap-2">
          <button onClick={leave} className="icon-btn" aria-label={t("menu")}>
            <IconBack rtl={lang === "ar"} />
          </button>
          <div className="flex items-center gap-2">
            <RookMark size={16} className="text-sky-300" />
            <Wordmark className="text-sm text-white" />
            {link.ranked && <span className="rounded-full bg-amber-300/15 px-2 py-0.5 text-[10px] font-bold text-amber-200">{t("ratedMatch")}</span>}
          </div>
          <button onClick={toggleSound} className="icon-btn" aria-label={t("sound")}>
            {sound ? <IconSoundOn /> : <IconSoundOff />}
          </button>
        </div>

        {!over && (link.selfAway || link.peerAway) && (
          <div className="shrink-0 rounded-xl border border-amber-300/30 bg-amber-300/10 px-3 py-1.5 text-center text-xs font-bold text-amber-100">
            {link.selfAway ? t("selfAway") : t("oppAway")}
          </div>
        )}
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
              <button className="ctl-btn ctl-btn-row" onClick={leave}>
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
            <h3 className="text-center text-3xl font-black text-white">{over.result === "w" ? t("youWin") : over.result === "l" ? t("youLose") : over.result === "x" ? t("connectionLost") : t("drawn")}</h3>
            <p className="mt-1 text-center text-sm text-slate-300">{t(over.reason)}</p>
            {link.ranked && ratingInfo && (
              <p className="mt-3 text-center text-sm font-bold text-sky-200">
                {t("ratingNow")}: <span dir="ltr" className="text-lg font-black text-white">{ratingInfo.elo}</span>{" "}
                <span dir="ltr" className={ratingInfo.delta >= 0 ? "text-emerald-300" : "text-rose-300"}>
                  ({ratingInfo.delta >= 0 ? "+" : ""}
                  {ratingInfo.delta})
                </span>
              </p>
            )}
            {!link.ranked && <p className="mt-2 text-center text-[11px] text-slate-400">{t("friendlyMatch")}</p>}
            {oppProfile && (
              <div className="mt-3 flex items-center justify-center gap-2.5 rounded-2xl border border-white/10 bg-white/5 px-3 py-2">
                <Avatar src={oppProfile.avatar} size={34} />
                <span className="min-w-0 truncate text-[13px] font-bold text-white">{oppProfile.name}</span>
                {oppIsFriend ? (
                  <span className="shrink-0 text-[11px] font-bold text-emerald-300">{t("friendNow")}</span>
                ) : (
                  <button className="ctl-btn ctl-btn-accent shrink-0 !px-3 !py-1.5 text-xs" onClick={() => (sfx.select(), addFriend(oppProfile.id, oppProfile.name, oppProfile.avatar))}>
                    + {t("addFriendFromGame")}
                  </button>
                )}
              </div>
            )}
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
                <button className="ctl-btn !py-3" onClick={leave}>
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
