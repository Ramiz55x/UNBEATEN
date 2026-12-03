import { useCallback, useEffect, useRef, useState } from "react";
import { Engine } from "./engine/engine";
import { LEVELS, type Level } from "./engine/levels";
import { Menu } from "./components/Menu";
import { GameView } from "./components/GameView";
import { useI18n } from "./lib/i18n";
import { setSoundEnabled } from "./lib/sound";
import {
  loadGame,
  loadSettings,
  loadStats,
  recordResult,
  saveGame,
  saveSettings,
  type SavedGame,
  type Settings,
  type Side,
} from "./lib/storage";
import { useAutoUpdate } from "./lib/updater";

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
  const [screen, setScreen] = useState<"menu" | "game">("menu");
  const [game, setGame] = useState<ActiveGame | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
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

  const setSettings = (s: Settings) => {
    setSettingsState(s);
    saveSettings(s);
  };

  const startNew = (s: Settings = settings) => {
    const level = LEVELS.find((l) => l.id === s.level) ?? LEVELS[2];
    const color: Side = s.side === "random" ? (Math.random() < 0.5 ? "w" : "b") : s.side;
    void getEngine().newGame();
    saveGame(null);
    setSaved(null);
    setGame({ key: ++keyRef.current, level, color, pgn: null });
    setScreen("game");
  };

  const continueGame = () => {
    if (!saved) return;
    const level = LEVELS.find((l) => l.id === saved.level) ?? LEVELS[2];
    void getEngine().newGame();
    setGame({ key: ++keyRef.current, level, color: saved.playerColor, pgn: saved.pgn });
    setScreen("game");
  };

  const exitToMenu = () => {
    setSaved(loadGame());
    setScreen("menu");
  };

  const onResult = (r: "w" | "d" | "l") => {
    if (!game) return;
    setStats(recordResult(game.level.id, r));
  };

  const toggleSound = () => setSettings({ ...settings, sound: !settings.sound });

  return (
    <div className="h-dvh w-full overflow-y-auto overflow-x-hidden">
      {screen === "menu" || !game ? (
        <Menu
          t={t}
          lang={lang}
          setLang={setLang}
          settings={settings}
          setSettings={setSettings}
          stats={stats}
          hasSaved={!!saved}
          online={online}
          update={update}
          onPlay={() => startNew()}
          onContinue={continueGame}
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
          toggleSound={toggleSound}
          update={update}
          onResult={onResult}
          onExit={exitToMenu}
          onRematch={() => startNew({ ...settings, level: game.level.id })}
        />
      )}
    </div>
  );
}
