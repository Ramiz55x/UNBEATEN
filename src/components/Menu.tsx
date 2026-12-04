import { useState } from "react";
import { LEVELS } from "../engine/levels";
import type { Lang, TKey } from "../lib/i18n";
import { sfx } from "../lib/sound";
import { BOARD_THEMES, type BoardTheme, type FinishedGame, type Settings, type Stats } from "../lib/storage";
import type { UpdateApi } from "../lib/updater";
import { BUILD_ID } from "../lib/updater";
import { IconChart, IconClose, IconDice, IconGear, IconLock, IconPlay, IconShield, IconSoundOff, IconSoundOn } from "./Icons";
import { Emblem, Wordmark } from "./Logo";
import { PieceSvg } from "./Pieces";

interface Props {
  t: (k: TKey) => string;
  lang: Lang;
  setLang: (l: Lang) => void;
  settings: Settings;
  setSettings: (s: Settings) => void;
  stats: Stats;
  hasSaved: boolean;
  last: FinishedGame | null;
  online: boolean;
  update: UpdateApi;
  onPlay: () => void;
  onContinue: () => void;
  onReviewLast: () => void;
}

export function Menu({ t, lang, setLang, settings, setSettings, stats, hasSaved, last, online, update, onPlay, onContinue, onReviewLast }: Props) {
  const [showSettings, setShowSettings] = useState(false);
  const selected = LEVELS.find((l) => l.id === settings.level)!;
  const unb = LEVELS[LEVELS.length - 1];
  const pick = (s: Settings) => {
    sfx.click();
    setSettings(s);
  };

  return (
    <div className="relative min-h-full w-full overflow-x-hidden">
      <div className="menu-bg" aria-hidden />
      <div className="relative z-10 mx-auto flex min-h-full w-full max-w-5xl flex-col px-4 pb-10 pt-5 sm:px-8">
        {/* top bar */}
        <div className="flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className={`status-dot ${online ? "bg-emerald-400 text-emerald-400" : "bg-amber-400 text-amber-400"}`} />
            <span className="text-slate-300">{online ? t("online") : t("offline")}</span>
            <span className="text-slate-600">•</span>
            <UpdateBadge t={t} update={update} />
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => (sfx.click(), setSettings({ ...settings, sound: !settings.sound }))} className="icon-btn" aria-label={t("sound")}>
              {settings.sound ? <IconSoundOn size={18} /> : <IconSoundOff size={18} />}
            </button>
            <button
              onClick={() => (sfx.click(), setShowSettings(true))}
              className="icon-btn"
              aria-label={t("settings")}
            >
              <IconGear size={18} />
            </button>
          </div>
        </div>

        {/* hero */}
        <header className="flex flex-col items-center pb-7 pt-4 text-center sm:pt-8">
          <div className="rise">
            <Emblem size={150} />
          </div>
          <h1 className="rise rise-1 mt-3 text-4xl sm:text-6xl">
            <Wordmark />
          </h1>
          <div className="rise rise-2 ornament mt-3">
            <span className="text-[10px]">◆</span>
          </div>
          <p className="rise rise-2 mt-3 text-sm font-bold uppercase tracking-[0.3em] text-amber-200/90">{t("tagline")}</p>
          <p className="rise rise-3 mt-2 text-xs text-slate-400">{t("subtitle")}</p>
        </header>

        {/* levels */}
        <section className="rise rise-3">
          <h2 className="section-title">{t("chooseLevel")}</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {LEVELS.filter((l) => !l.unbeatable).map((l) => {
              const st = stats[l.id];
              const active = settings.level === l.id;
              return (
                <button key={l.id} onClick={() => pick({ ...settings, level: l.id })} className={`level-card ${active ? "level-card-active" : ""}`}>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-black text-amber-300/80">0{l.id}</span>
                    {st && st.w > 0 && (
                      <span className="flex items-center gap-1 text-[10px] font-bold text-emerald-400">
                        <IconTrophy11 /> {t("beaten")}
                      </span>
                    )}
                  </div>
                  <div className="mt-2 text-lg font-extrabold text-white">{t(l.key as TKey)}</div>
                  <div className="text-xs text-sky-300/80" dir="ltr">
                    ≈ {l.elo} Elo
                  </div>
                  <div className="level-bars mt-3 flex gap-[3px]" dir="ltr">
                    {Array.from({ length: 8 }).map((_, i) => (
                      <span key={i} className={`h-1 flex-1 rounded-full ${i < l.id ? "bg-amber-400" : "bg-white/10"}`} />
                    ))}
                  </div>
                </button>
              );
            })}
          </div>

          {/* UNBEATEN boss card */}
          <button onClick={() => pick({ ...settings, level: unb.id })} className={`boss-card mt-3 w-full ${settings.level === unb.id ? "boss-card-active" : ""}`}>
            <div className="relative z-10 flex items-center justify-between gap-4 text-start">
              <div>
                <div className="flex items-center gap-3">
                  <span className="rounded bg-red-500/20 px-2 py-0.5 text-[10px] font-black tracking-widest text-red-300">09</span>
                  <Wordmark className="text-xl text-white sm:text-2xl" />
                </div>
                <p className="mt-2 text-sm text-red-100/90">{t("lv9desc")}</p>
                <p className="mt-1 flex items-center gap-1.5 text-[11px] text-red-300/70">
                  <IconLock size={12} /> {t("lv9warn")}
                </p>
              </div>
              <div className="flex flex-col items-center">
                <span className="boss-infinity">∞</span>
                {stats[unb.id] && (
                  <span className="text-[10px] font-bold text-red-200/80" dir="ltr">
                    {stats[unb.id].w}W · {stats[unb.id].d}D · {stats[unb.id].l}L
                  </span>
                )}
              </div>
            </div>
          </button>
        </section>

        {/* side + play */}
        <section className="rise rise-4 mt-8 flex flex-col items-center gap-5">
          <div className="w-full max-w-md">
            <h2 className="section-title">{t("chooseSide")}</h2>
            <div className="seg grid-cols-3">
              {(
                [
                  ["w", t("white")],
                  ["random", t("random")],
                  ["b", t("black")],
                ] as const
              ).map(([v, label]) => (
                <button key={v} onClick={() => pick({ ...settings, side: v })} className={`seg-item ${settings.side === v ? "seg-item-active" : ""}`}>
                  {v === "random" ? <IconDice size={22} /> : <PieceSvg type="k" color={v} size={28} />}
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex w-full max-w-md flex-col gap-3">
            <button
              onClick={() => (sfx.start(), onPlay())}
              className={`play-btn ${selected.unbeatable ? "play-btn-red" : ""}`}
            >
              <IconPlay size={20} className="me-2" />
              {t("play")}
              <span className="mx-3 opacity-50">·</span>
              <span className="opacity-90">{t(selected.key as TKey)}</span>
            </button>
            {hasSaved && (
              <button onClick={() => (sfx.click(), onContinue())} className="ghost-btn">
                {t("continue")}
              </button>
            )}
            {last && last.pgn && (
              <button onClick={() => (sfx.click(), onReviewLast())} className="ghost-btn ghost-btn-gold">
                <IconChart size={18} /> {t("reviewLast")}
              </button>
            )}
          </div>
        </section>

        <footer className="mt-10 flex flex-col items-center gap-2 text-center">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-300/80">
            <IconShield size={14} /> {t("secure")}
          </div>
          <div className="text-[10px] text-slate-500">{t("privacy")}</div>
          <div className="text-[10px] tracking-widest text-slate-600" dir="ltr">
            UNBEATEN · Stockfish 19 (GPLv3) · build {BUILD_ID.slice(0, 7)}
          </div>
        </footer>
      </div>

      {showSettings && (
        <SettingsModal t={t} lang={lang} setLang={setLang} settings={settings} setSettings={setSettings} onClose={() => setShowSettings(false)} />
      )}
    </div>
  );
}

function IconTrophy11() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}

function SettingsModal({
  t,
  lang,
  setLang,
  settings,
  setSettings,
  onClose,
}: {
  t: (k: TKey) => string;
  lang: Lang;
  setLang: (l: Lang) => void;
  settings: Settings;
  setSettings: (s: Settings) => void;
  onClose: () => void;
}) {
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="mb-5 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-lg font-extrabold text-white">
            <IconGear size={20} className="text-amber-300" /> {t("settings")}
          </h3>
          <button className="icon-btn !h-9 !w-9" onClick={onClose} aria-label={t("close")}>
            <IconClose size={16} />
          </button>
        </div>

        <h4 className="section-title">{t("boardStyle")}</h4>
        <div className="grid grid-cols-4 gap-3">
          {(Object.keys(BOARD_THEMES) as BoardTheme[]).map((k) => {
            const c = BOARD_THEMES[k];
            return (
              <div key={k} className="flex flex-col items-center gap-1.5">
                <button
                  onClick={() => (sfx.click(), setSettings({ ...settings, theme: k }))}
                  className={`theme-swatch w-full ${settings.theme === k ? "theme-swatch-active" : ""}`}
                  aria-label={c.name[lang]}
                >
                  {Array.from({ length: 16 }).map((_, i) => (
                    <span key={i} style={{ background: (Math.floor(i / 4) + (i % 4)) % 2 ? c.dark : c.light }} />
                  ))}
                </button>
                <span className={`text-[11px] font-bold ${settings.theme === k ? "text-amber-300" : "text-slate-400"}`}>{c.name[lang]}</span>
              </div>
            );
          })}
        </div>

        <h4 className="section-title mt-6">{t("sound")}</h4>
        <div className="seg grid-cols-2">
          {([true, false] as const).map((v) => (
            <button key={String(v)} onClick={() => (setSettings({ ...settings, sound: v }), v && sfx.click())} className={`seg-item ${settings.sound === v ? "seg-item-active" : ""}`}>
              {v ? <IconSoundOn size={18} /> : <IconSoundOff size={18} />}
              {v ? t("yes") : t("no")}
            </button>
          ))}
        </div>

        <h4 className="section-title mt-6">{t("language")}</h4>
        <div className="seg grid-cols-2">
          {(["ar", "en"] as const).map((l) => (
            <button key={l} onClick={() => (sfx.click(), setLang(l))} className={`seg-item ${lang === l ? "seg-item-active" : ""}`}>
              {l === "ar" ? "العربية" : "English"}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function UpdateBadge({
  t,
  update,
}: {
  t: (k: TKey) => string;
  update: UpdateApi;
}) {
  if (update.state === "checking") return <span className="text-slate-400">{t("update_checking")}</span>;
  if (update.state === "downloading")
    return (
      <span className="text-sky-300">
        {t("update_downloading")} {update.percent ? `${Math.floor(update.percent)}%` : ""}
      </span>
    );
  if (update.state === "installing") return <span className="text-amber-300">{t("update_installing")}</span>;
  if (update.state === "ready")
    return (
      <button onClick={update.apply} className="rounded-full bg-amber-400 px-2.5 py-0.5 font-bold text-slate-900 hover:bg-amber-300">
        {t("update_apply")}
      </button>
    );
  if (update.state === "uptodate") return <span className="text-slate-500">✓ {t("update_uptodate")}</span>;
  return null;
}
