import { useCallback, useEffect, useRef, useState } from "react";
import { Engine } from "./engine/engine";
import { CUSTOM_LEVEL_ID, clampElo, customLevel, levelFor, type Level } from "./engine/levels";
import { Menu } from "./components/Menu";
import { GameView } from "./components/GameView";
import { useI18n } from "./lib/i18n";
import { setSoundEnabled, unlockAudio } from "./lib/sound";
import {
  loadGame,
  loadLast,
  loadPending,
  loadSettings,
  loadStats,
  recordResult,
  settlePending,
  type Rating,
  saveGame,
  saveSettings,
  type SavedGame,
  type Settings,
  type Side,
} from "./lib/storage";
import { useAutoUpdate } from "./lib/updater";
import { ReviewView } from "./components/ReviewView";
import { UpdateScreen } from "./components/UpdateScreen";
import { OnlineLobby } from "./components/OnlineLobby";
import { OnlineGame } from "./components/OnlineGame";
import type { Link } from "./online/net";
import { AchievementToast } from "./components/AchievementsTab";
import { recordAbandon } from "./lib/achievements";

interface ActiveGame {
  key: number;
  level: Level;
  color: Side;
  pgn: string | null;
}

export default function App() {
  const { lang, setLang, t } = useI18n();
  const [settings, setSettingsState] = useState<Settings>(loadSettings);
  const [stats, setStats] = useState(loadStats);
  const [saved, setSaved] = useState<SavedGame | null>(loadGame);
  const [last, setLast] = useState(loadLast);
  const [screen, setScreen] = useState<"menu" | "game" | "review" | "lobby" | "online">("menu");
  const [game, setGame] = useState<ActiveGame | null>(null);
  // a rated match that was abandoned by closing the app counts as a loss (it also ends the online win streak)
  const [rating, setRating] = useState<Rating>(() => {
    const pending = loadPending();
    const r = settlePending();
    if (pending?.counted) recordAbandon();
    return r;
  });
  const [online, setOnline] = useState(navigator.onLine);
  const [link, setLink] = useState<Link | null>(null);
  /** set when the lobby is opened from the friends list: the friend's room code */
  const [lobbyCode, setLobbyCode] = useState<string | null>(null);
  const engineRef = useRef<Engine | null>(null);
  const keyRef = useRef(0);

  const getEngine = useCallback(() => {
    if (!engineRef.current) engineRef.current = new Engine();
    return engineRef.current;
  }, []);

  const update = useAutoUpdate(screen === "menu");

  // warm up the engine while the user is on the menu
  useEffect(() => {
    getEngine();
  }, [getEngine]);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  useEffect(() => setSoundEnabled(settings.sound), [settings.sound]);

  // mobile browsers only allow audio after the first touch; also hide the phone's status bar
  // (browser fullscreen on touch devices – the installed app / APK is already fullscreen)
  useEffect(() => {
    const touchDevice = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    const standalone = window.matchMedia?.("(display-mode: fullscreen), (display-mode: standalone)").matches ?? false;
    const goFullscreen = () => {
      if (!touchDevice || standalone || document.fullscreenElement) return;
      const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
      try {
        const r = el.requestFullscreen ? el.requestFullscreen({ navigationUI: "hide" }) : el.webkitRequestFullscreen?.();
        if (r && typeof (r as Promise<void>).catch === "function") (r as Promise<void>).catch(() => undefined);
      } catch {
        /* not allowed – ignore */
      }
    };
    const unlock = () => {
      unlockAudio();
      goFullscreen();
    };
    const evs = ["pointerdown", "touchend", "click", "keydown"] as const;
    evs.forEach((e) => window.addEventListener(e, unlock, { passive: true }));
    return () => evs.forEach((e) => window.removeEventListener(e, unlock));
  }, []);

  const setSettings = (s: Settings) => {
    setSettingsState(s);
    saveSettings(s);
  };

  const startNew = (s: Settings = settings) => {
    const level = s.level === CUSTOM_LEVEL_ID ? customLevel(s.aiElo) : levelFor(s.level);
    const color: Side = s.side === "random" ? (Math.random() < 0.5 ? "w" : "b") : s.side;
    void getEngine().newGame();
    saveGame(null);
    setSaved(null);
    setGame({ key: ++keyRef.current, level, color, pgn: null });
    setScreen("game");
  };

  /** "Play vs AI": own colour + ELO chosen by the player (remembered for next time) */
  const startAI = (side: Side | "random", elo: number) => {
    const e = clampElo(elo);
    const s: Settings = { ...settings, side, aiElo: e, level: CUSTOM_LEVEL_ID };
    // the normal level list keeps its own selection; only colour + ELO are remembered
    setSettings({ ...settings, side, aiElo: e });
    startNew(s);
  };

  const continueGame = () => {
    if (!saved) return;
    const level = levelFor(saved.level, saved.elo);
    void getEngine().newGame();
    setGame({ key: ++keyRef.current, level, color: saved.playerColor, pgn: saved.pgn });
    setScreen("game");
  };

  const exitToMenu = () => {
    setSaved(loadGame());
    setLast(loadLast());
    setScreen("menu");
  };

  const onResult = (r: "w" | "d" | "l") => {
    if (!game) return;
    setStats(recordResult(game.level.id, r));
  };

  const reviewLast = () => {
    if (!last) return;
    void getEngine().newGame();
    setScreen("review");
  };

  const toggleSound = () => setSettings({ ...settings, sound: !settings.sound });

  return (
    <div className="h-full w-full overflow-hidden">
      <AchievementToast lang={lang} />
      {/* Start-up update gate: shown only when online AND an update exists. Offline → never shown. */}
      {update.blocking && <UpdateScreen t={t} lang={lang} update={update} theme={settings.theme} />}
      {screen === "lobby" ? (
        <OnlineLobby
          t={t}
          lang={lang}
          online={online}
          rating={rating}
          initialCode={lobbyCode}
          onBack={() => {
            setLobbyCode(null);
            setScreen("menu");
          }}
          onLink={(l) => {
            setLink(l);
            setScreen("online");
          }}
        />
      ) : screen === "online" && link ? (
        <OnlineGame
          key={link.peer.id}
          t={t}
          lang={lang}
          engine={getEngine()}
          link={link}
          sound={settings.sound}
          theme={settings.theme}
          toggleSound={toggleSound}
          onRating={setRating}
          onExit={() => {
            link.close();
            setLink(null);
            setScreen("menu");
          }}
        />
      ) : screen === "review" && last ? (
        <ReviewView
          t={t}
          lang={lang}
          engine={getEngine()}
          pgn={last.pgn}
          level={levelFor(last.level, last.elo)}
          playerColor={last.playerColor}
          theme={settings.theme}
          onClose={() => setScreen("menu")}
        />
      ) : screen === "menu" || !game ? (
        <Menu
          t={t}
          lang={lang}
          setLang={setLang}
          settings={settings}
          setSettings={setSettings}
          stats={stats}
          hasSaved={!!saved}
          last={last}
          online={online}
          rating={rating}
          update={update}
          onPlay={() => startNew()}
          onPlayAI={startAI}
          onContinue={continueGame}
          onReviewLast={reviewLast}
          onOnline={() => {
            setLobbyCode(null);
            setScreen("lobby");
          }}
          onPlayFriend={(code) => {
            setLobbyCode(code);
            setScreen("lobby");
          }}
        />
      ) : (
        <GameView
          key={game.key}
          t={t}
          lang={lang}
          engine={getEngine()}
          level={game.level}
          playerColor={game.color}
          initialPgn={game.pgn}
          sound={settings.sound}
          theme={settings.theme}
          toggleSound={toggleSound}
          update={update}
          onResult={onResult}
          onExit={exitToMenu}
          onRematch={() => startNew({ ...settings, level: game.level.id, aiElo: game.level.elo ?? settings.aiElo })}
        />
      )}
    </div>
  );
}
