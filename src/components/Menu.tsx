import { LEVELS } from "../engine/levels";
import type { Lang, TKey } from "../lib/i18n";
import type { Settings, Stats } from "../lib/storage";
import type { UpdateState } from "../lib/updater";
import { BUILD_ID } from "../lib/updater";
import { RookMark, Wordmark } from "./Logo";

interface Props {
  t: (k: TKey) => string;
  lang: Lang;
  setLang: (l: Lang) => void;
  settings: Settings;
  setSettings: (s: Settings) => void;
  stats: Stats;
  hasSaved: boolean;
  online: boolean;
  update: { state: UpdateState; percent?: number; apply: () => void };
  onPlay: () => void;
  onContinue: () => void;
}

export function Menu({ t, lang, setLang, settings, setSettings, stats, hasSaved, online, update, onPlay, onContinue }: Props) {
  const selected = LEVELS.find((l) => l.id === settings.level)!;
  const unb = LEVELS[LEVELS.length - 1];

  return (
    <div className="relative min-h-full w-full overflow-x-hidden">
      <div className="menu-bg" aria-hidden />
      <div className="relative z-10 mx-auto flex min-h-full w-full max-w-5xl flex-col px-4 pb-10 pt-6 sm:px-8">
        {/* top bar */}
        <div className="flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className={`status-dot ${online ? "bg-emerald-400" : "bg-amber-400"}`} />
            <span className="text-slate-300">{online ? t("online") : t("offline")}</span>
            <span className="text-slate-600">•</span>
            <UpdateBadge t={t} update={update} />
          </div>
          <button
            onClick={() => setLang(lang === "ar" ? "en" : "ar")}
            className="rounded-full border border-white/15 bg-white/5 px-3 py-1 font-semibold tracking-wider text-slate-200 transition hover:bg-white/10"
          >
            {lang === "ar" ? "EN" : "عربي"}
          </button>
        </div>

        {/* hero */}
        <header className="flex flex-col items-center pb-8 pt-8 text-center sm:pt-12">
          <div className="hero-icon">
            <RookMark size={84} className="text-white drop-shadow-[0_0_24px_rgba(120,180,255,0.55)]" />
          </div>
          <h1 className="mt-5 text-4xl sm:text-6xl">
            <Wordmark />
          </h1>
          <p className="mt-3 text-sm font-semibold uppercase tracking-[0.3em] text-sky-300/80">{t("tagline")}</p>
          <p className="mt-2 text-xs text-slate-400">{t("subtitle")}</p>
        </header>

        {/* levels */}
        <section>
          <h2 className="mb-3 text-xs font-bold uppercase tracking-[0.25em] text-slate-400">{t("chooseLevel")}</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {LEVELS.filter((l) => !l.unbeatable).map((l) => {
              const st = stats[l.id];
              const active = settings.level === l.id;
              return (
                <button
                  key={l.id}
                  onClick={() => setSettings({ ...settings, level: l.id })}
                  className={`level-card ${active ? "level-card-active" : ""}`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-500">0{l.id}</span>
                    {st && st.w > 0 && <span className="text-[10px] font-bold text-emerald-400">✓ {t("beaten")}</span>}
                  </div>
                  <div className="mt-2 text-lg font-bold text-white">{t(l.key as TKey)}</div>
                  <div className="text-xs text-sky-300/80" dir="ltr">
                    ≈ {l.elo} Elo
                  </div>
                  <div className="mt-3 flex gap-[3px]" dir="ltr">
                    {Array.from({ length: 8 }).map((_, i) => (
                      <span key={i} className={`h-1 flex-1 rounded-full ${i < l.id ? "bg-sky-400" : "bg-white/10"}`} />
                    ))}
                  </div>
                </button>
              );
            })}
          </div>

          {/* UNBEATEN boss card */}
          <button
            onClick={() => setSettings({ ...settings, level: unb.id })}
            className={`boss-card mt-3 w-full ${settings.level === unb.id ? "boss-card-active" : ""}`}
          >
            <div className="relative z-10 flex items-center justify-between gap-4 text-start">
              <div>
                <div className="flex items-center gap-3">
                  <span className="rounded bg-red-500/20 px-2 py-0.5 text-[10px] font-black tracking-widest text-red-300">09</span>
                  <Wordmark className="text-xl text-white sm:text-2xl" />
                </div>
                <p className="mt-2 text-sm text-red-100/90">{t("lv9desc")}</p>
                <p className="mt-1 text-[11px] text-red-300/70">⚠ {t("lv9warn")}</p>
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
        <section className="mt-8 flex flex-col items-center gap-5">
          <div className="w-full max-w-md">
            <h2 className="mb-3 text-center text-xs font-bold uppercase tracking-[0.25em] text-slate-400">{t("chooseSide")}</h2>
            <div className="grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-black/30 p-1.5">
              {(
                [
                  ["w", t("white"), "♔"],
                  ["random", t("random"), "⚄"],
                  ["b", t("black"), "♚"],
                ] as const
              ).map(([v, label, icon]) => (
                <button
                  key={v}
                  onClick={() => setSettings({ ...settings, side: v })}
                  className={`flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold transition ${
                    settings.side === v ? "bg-sky-500/90 text-white shadow-lg shadow-sky-500/30" : "text-slate-300 hover:bg-white/5"
                  }`}
                >
                  <span className="text-xl leading-none">{icon}</span>
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex w-full max-w-md flex-col gap-3">
            <button onClick={onPlay} className={`play-btn ${selected.unbeatable ? "play-btn-red" : ""}`}>
              <span dir="ltr" className="mr-2">▶</span>
              {t("play")}
              <span className="mx-3 opacity-60">·</span>
              <span className="opacity-90">{t(selected.key as TKey)}</span>
            </button>
            {hasSaved && (
              <button
                onClick={onContinue}
                className="rounded-2xl border border-white/15 bg-white/5 py-3 text-sm font-bold text-slate-100 transition hover:bg-white/10"
              >
                {t("continue")}
              </button>
            )}
          </div>
        </section>

        <footer className="mt-10 text-center text-[10px] tracking-widest text-slate-600" dir="ltr">
          UNBEATEN · Stockfish 19 (GPLv3) · build {BUILD_ID.slice(0, 7)}
        </footer>
      </div>
    </div>
  );
}

export function UpdateBadge({
  t,
  update,
}: {
  t: (k: TKey) => string;
  update: { state: UpdateState; percent?: number; apply: () => void };
}) {
  if (update.state === "checking") return <span className="text-slate-400">{t("update_checking")}</span>;
  if (update.state === "downloading")
    return (
      <span className="text-sky-300">
        {t("update_downloading")} {update.percent ? `${Math.round(update.percent)}%` : ""}
      </span>
    );
  if (update.state === "ready")
    return (
      <button onClick={update.apply} className="rounded-full bg-sky-500 px-2.5 py-0.5 font-bold text-white hover:bg-sky-400">
        {t("update_apply")}
      </button>
    );
  if (update.state === "uptodate") return <span className="text-slate-500">✓ {t("update_uptodate")}</span>;
  return null;
}
