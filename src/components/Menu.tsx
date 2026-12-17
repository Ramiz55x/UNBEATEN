import { useState, type ReactNode } from "react";
import { LEVELS } from "../engine/levels";
import { AiSetup } from "./AiSetup";
import type { Lang, TKey } from "../lib/i18n";
import { sfx } from "../lib/sound";
import { BOARD_THEMES, type BoardTheme, type FinishedGame, type Rating, type Settings, type Side, type Stats } from "../lib/storage";
import type { UpdateApi } from "../lib/updater";
import { BUILD_ID } from "../lib/updater";
import { IconBulb, IconChart, IconClose, IconDice, IconGear, IconPlay, IconShield, IconSoundOff, IconSoundOn } from "./Icons";
import { Emblem, Wordmark } from "./Logo";
import { PieceSvg } from "./Pieces";
import { Avatar } from "./Avatar";
import { ProfileView } from "./ProfileView";
import { useProfile } from "../lib/profile";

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
  rating: Rating;
  update: UpdateApi;
  onPlay: () => void;
  onPlayAI: (side: Side | "random", elo: number) => void;
  onContinue: () => void;
  onReviewLast: () => void;
  onOnline: () => void;
  /** open the online lobby inside a friend's room */
  onPlayFriend: (code: string) => void;
}

export function Menu({ t, lang, setLang, settings, setSettings, stats, hasSaved, last, online, rating, update, onPlay, onPlayAI, onContinue, onReviewLast, onOnline, onPlayFriend }: Props) {
  const profile = useProfile();
  const [showProfile, setShowProfile] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showAi, setShowAi] = useState(false);
  const selected = LEVELS.find((l) => l.id === settings.level)!;
  const unb = LEVELS[LEVELS.length - 1];
  const pick = (s: Settings) => {
    sfx.click();
    setSettings(s);
  };

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div className="menu-bg" aria-hidden />
      <div className="menu-shell relative z-10 mx-auto flex h-full w-full max-w-5xl flex-col gap-2.5 overflow-y-auto px-4 py-3 sm:px-8">
        {/* top bar: identity on one side, quick settings on the other */}
        <div className="flex shrink-0 items-center justify-between gap-3 text-xs">
          <div className="flex min-w-0 items-center gap-3">
            <button
              onClick={() => (sfx.click(), setShowProfile(true))}
              className="flex h-10 max-w-[160px] shrink-0 items-center gap-2 rounded-full border border-white/10 bg-white/5 py-1 ps-1 pe-3 transition hover:bg-white/10 active:scale-95"
              aria-label={t("profile")}
            >
              <Avatar src={profile.avatar} size={30} className="!rounded-full" />
              <span className="min-w-0 text-start leading-tight">
                <span className="block truncate text-[12px] font-bold text-white">{profile.name}</span>
                <span className="block text-[10px] text-slate-400">{t("profile")}</span>
              </span>
            </button>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className={`status-dot ${online ? "bg-emerald-400" : "bg-slate-500"}`} />
              <span className="text-slate-300">{online ? t("online") : t("offline")}</span>
              <UpdateBadge t={t} update={update} />
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button onClick={() => (sfx.click(), setSettings({ ...settings, sound: !settings.sound }))} className="icon-btn" aria-label={t("sound")}>
              {settings.sound ? <IconSoundOn size={18} /> : <IconSoundOff size={18} />}
            </button>
            <button onClick={() => (sfx.click(), setShowSettings(true))} className="icon-btn menu-labeled" aria-label={t("settings")}>
              <IconGear size={18} />
              <span>{t("settings")}</span>
            </button>
          </div>
        </div>

        <div className="menu-grid">
          <header className="menu-hero flex flex-col items-center justify-center gap-1.5 text-center">
            <div className="menu-emblem rise">
              <Emblem size={84} />
            </div>
            <h1 className="rise rise-1 text-3xl sm:text-5xl">
              <Wordmark />
            </h1>
            <p className="rise rise-2 text-[11px] font-semibold uppercase tracking-[0.28em] text-slate-400 [@media(max-height:680px)]:hidden">{t("tagline")}</p>
          </header>

          {/* new game: opponent → side → start */}
          <section className="menu-game menu-panel rise rise-2">
            <h2 className="menu-title">{t("newGame")}</h2>
            <h3 className="section-title"><span className="step-no">1</span>{t("chooseLevel")}</h3>
            <div className="grid grid-cols-4 gap-2">
              {LEVELS.filter((l) => !l.unbeatable).map((l) => {
                const st = stats[l.id];
                const active = settings.level === l.id;
                return (
                  <button key={l.id} onClick={() => pick({ ...settings, level: l.id })} className={`level-card ${active ? "level-card-active" : ""}`}>
                    <div className="flex items-center justify-center gap-1 text-[10px] font-bold text-slate-400" dir="ltr">
                      <span>0{l.id}</span>
                      {st && st.w > 0 && (
                        <span className="text-emerald-400" title={t("beaten")}>
                          <IconTrophy11 />
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[12px] font-extrabold leading-tight text-white sm:text-sm">{t(l.key as TKey)}</div>
                    <div className="mt-0.5 text-[10px] text-sky-300/80" dir="ltr">
                      {l.elo}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* UNBEATEN level */}
            <button onClick={() => pick({ ...settings, level: unb.id })} className={`boss-card mt-2 ${settings.level === unb.id ? "boss-card-active" : ""}`}>
              <div className="flex items-center justify-between gap-3 text-start">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-rose-200">09</span>
                    <Wordmark className="text-base text-white" />
                  </div>
                  <p className="mt-1 truncate text-[12px] text-rose-100/80">{t("lv9desc")}</p>
                </div>
                <div className="flex shrink-0 flex-col items-center">
                  <span className="boss-infinity">∞</span>
                  {stats[unb.id] && (
                    <span className="text-[9px] font-bold text-rose-200/80" dir="ltr">
                      {stats[unb.id].w}W · {stats[unb.id].d}D · {stats[unb.id].l}L
                    </span>
                  )}
                </div>
              </div>
            </button>

            <div>
              <h3 className="section-title"><span className="step-no">2</span>{t("chooseSide")}</h3>
              <div className="seg grid-cols-3">
                {(
                  [
                    ["w", t("white")],
                    ["random", t("random")],
                    ["b", t("black")],
                  ] as const
                ).map(([v, label]) => (
                  <button key={v} onClick={() => pick({ ...settings, side: v })} className={`seg-item ${settings.side === v ? "seg-item-active" : ""}`}>
                    {v === "random" ? <IconDice size={20} /> : <PieceSvg type="k" color={v} size={24} />}
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <button onClick={() => (sfx.start(), onPlay())} className={`play-btn gap-2.5 ${selected.unbeatable ? "play-btn-red" : ""}`}>
              <IconPlay size={18} />
              {t("play")}
              <span className="rounded-full bg-black/10 px-2.5 py-0.5 text-[12px]">{t(selected.key as TKey)}</span>
            </button>
          </section>

          <section className="menu-modes menu-panel rise rise-3">
            <h2 className="section-title">{t("modes")}</h2>
            <div className="mode-grid">
              {hasSaved && <ModeButton accent icon={<IconPlay size={18} />} title={t("continue")} sub={t("continueSub")} onClick={() => (sfx.click(), onContinue())} />}
              <ModeButton icon={<IconBulb size={18} />} title={t("playAI")} sub={t("customSub")} onClick={() => (sfx.click(), setShowAi(true))} />
              <ModeButton
                icon={<IconUsers />}
                title={t("playFriend")}
                sub={online ? `${t("friendSub")} · ${rating.elo}` : t("needNet")}
                disabled={!online}
                onClick={() => (sfx.click(), onOnline())}
              />
              {last && last.pgn && <ModeButton icon={<IconChart size={18} />} title={t("reviewLast")} sub={t("reviewSub")} onClick={() => (sfx.click(), onReviewLast())} />}
            </div>
          </section>
        </div>

        <footer className="flex shrink-0 flex-col items-center gap-0.5 text-center [@media(max-height:680px)]:hidden">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold text-emerald-300/70">
            <IconShield size={12} /> {t("secure")} · <span className="font-normal text-slate-500">{t("privacy")}</span>
          </div>
          <div className="text-[9px] tracking-widest text-slate-600" dir="ltr">
            UNBEATEN · Stockfish 19 (GPLv3) · build {BUILD_ID.slice(0, 7)}
          </div>
        </footer>
      </div>

      {showAi && (
        <AiSetup
          t={t}
          lang={lang}
          initialSide={settings.side}
          initialElo={settings.aiElo}
          onClose={() => setShowAi(false)}
          onStart={(side, elo) => {
            setShowAi(false);
            onPlayAI(side, elo);
          }}
        />
      )}

      {showProfile && (
        <ProfileView
          t={t}
          lang={lang}
          rating={rating}
          online={online}
          onClose={() => setShowProfile(false)}
          onPlayFriend={(code) => {
            setShowProfile(false);
            onPlayFriend(code);
          }}
        />
      )}

      {showSettings && (
        <SettingsModal t={t} lang={lang} setLang={setLang} settings={settings} setSettings={setSettings} onClose={() => setShowSettings(false)} />
      )}
    </div>
  );
}

function ModeButton({ icon, title, sub, accent, disabled, onClick }: { icon: ReactNode; title: string; sub: string; accent?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} disabled={disabled} className={`ghost-btn mode-btn ${accent ? "ghost-btn-accent" : ""}`}>
      <span className="mode-icon">{icon}</span>
      <span className="min-w-0 flex-1 text-start">
        <span className="block text-[13px] leading-tight">{title}</span>
        <span className="mt-0.5 block text-[10px] font-medium leading-tight text-slate-400">{sub}</span>
      </span>
      <span className="mode-arrow rtl:rotate-180" aria-hidden>›</span>
    </button>
  );
}

function IconUsers() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="9" cy="8" r="4" />
      <path d="M2 21a7 7 0 0 1 14 0M16 4a4 4 0 0 1 0 8M18 14.5a7 7 0 0 1 4 6.5" />
    </svg>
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
      <div className="modal modal-scroll" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-lg font-extrabold text-white">
            <IconGear size={20} className="text-sky-300" /> {t("settings")}
          </h3>
          <button className="icon-btn !h-9 !w-9" onClick={onClose} aria-label={t("close")}>
            <IconClose size={16} />
          </button>
        </div>

        <div className="setting-group">
        <h4 className="section-title">{t("language")}</h4>
        <div className="seg grid-cols-2">
          {(["ar", "en"] as const).map((l) => (
            <button key={l} onClick={() => (sfx.click(), setLang(l))} className={`seg-item ${lang === l ? "seg-item-active" : ""}`}>
              {l === "ar" ? "العربية" : "English"}
            </button>
          ))}
        </div>
        </div>
        <div className="setting-group">
        <h4 className="section-title">{t("sound")}</h4>
        <div className="seg grid-cols-2">
          {([true, false] as const).map((v) => (
            <button key={String(v)} onClick={() => (setSettings({ ...settings, sound: v }), v && sfx.click())} className={`seg-item ${settings.sound === v ? "seg-item-active" : ""}`}>
              {v ? <IconSoundOn size={18} /> : <IconSoundOff size={18} />}
              {v ? t("soundOn") : t("soundOff")}
            </button>
          ))}
        </div>
        </div>
        <div className="setting-group">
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
                <span className={`text-[11px] font-bold ${settings.theme === k ? "text-sky-300" : "text-slate-400"}`}>{c.name[lang]}</span>
              </div>
            );
          })}
        </div>
        </div>
        <button className="play-btn mt-3" onClick={onClose}>{t("done")}</button>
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
  if (update.state === "installing") return <span className="text-sky-300">{t("update_installing")}</span>;
  if (update.state === "ready")
    return (
      <button onClick={update.apply} className="rounded-full bg-sky-400 px-2.5 py-0.5 font-bold text-slate-900 hover:bg-sky-300">
        {t("update_apply")}
      </button>
    );
  if (update.state === "uptodate")
    return (
      <button onClick={update.recheck} className="text-slate-500">
        ✓ {t("update_uptodate")}
      </button>
    );
  if (update.state === "idle" && update.error)
    return (
      <button onClick={update.recheck} className="text-amber-300 underline decoration-dotted">
        {t("update_failed")}
        {update.error !== "unreachable" && (
          <bdi dir="ltr" className="ms-1 text-[10px] opacity-70">
            ({update.error.slice(0, 40)})
          </bdi>
        )}
      </button>
    );
  return null;
}
