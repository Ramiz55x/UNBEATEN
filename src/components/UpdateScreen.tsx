import { useEffect, useRef, useState } from "react";
import type { Lang, TKey } from "../lib/i18n";
import { formatProgress, formatSize, formatSpeed } from "../lib/format";
import type { BoardTheme } from "../lib/storage";
import type { UpdateApi } from "../lib/updater";
import { ChessShowcase } from "./ChessShowcase";
import { Emblem, Wordmark } from "./Logo";

interface Props {
  t: (k: TKey) => string;
  lang: Lang;
  update: UpdateApi;
  theme: BoardTheme;
}

/**
 * Eases the displayed value towards the real one. Android reports progress in coarse steps, so between
 * two reports the bar creeps forward slowly (never past the next step) to show the download is alive.
 */
function useSmooth(target: number, coarse: boolean) {
  const [v, setV] = useState(target);
  const r = useRef({ v: target, target, coarse, since: performance.now() });
  useEffect(() => {
    r.current.target = target;
    r.current.since = performance.now();
    if (target === 0) r.current.v = 0;
  }, [target]);
  useEffect(() => {
    r.current.coarse = coarse;
  }, [coarse]);
  useEffect(() => {
    let raf = 0;
    let prev = performance.now();
    const step = (now: number) => {
      const s = r.current;
      const dt = Math.min(0.1, (now - prev) / 1000);
      prev = now;
      let goal = s.target;
      if (s.coarse && s.target < 100) {
        const creep = Math.min(9, ((now - s.since) / 1000) * 0.9);
        goal = Math.min(s.target + creep, Math.floor(s.target / 10) * 10 + 9, 99);
      }
      if (goal > s.v) s.v = Math.min(goal, s.v + Math.max(0.02, (goal - s.v) * (1 - Math.exp(-dt * 7))));
      if (Math.abs(s.v - shown) >= 0.05 || s.v === goal) {
        shown = s.v;
        setV(s.v);
      }
      raf = requestAnimationFrame(step);
    };
    let shown = -1;
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, []);
  return v;
}

function Progress({ t, lang, update }: { t: Props["t"]; lang: Lang; update: UpdateApi }) {
  const known = update.total > 0 || update.percent > 0;
  const shown = useSmooth(update.state === "ready" || update.state === "installing" ? 100 : update.percent, update.coarse);
  const pct = Math.min(100, Math.floor(shown));
  const loaded = update.total > 0 ? (update.total * Math.min(100, shown)) / 100 : update.loaded;

  return (
    <div className="w-full">
      <div className="mb-2 flex items-end justify-between gap-3">
        <div className="text-[13px] font-semibold text-slate-300">
          {update.total > 0 ? (
            <>
              {t("update_size")}: <bdi dir="ltr" className="text-amber-200">{formatSize(update.total, lang)}</bdi>
            </>
          ) : (
            t("update_downloading")
          )}
        </div>
        <bdi dir="ltr" className="gold-text text-4xl font-black leading-none tabular-nums">
          {known ? `${pct}%` : "…"}
        </bdi>
      </div>

      <div
        className={`upd-bar ${known ? "" : "upd-indeterminate"}`}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={known ? pct : undefined}
        aria-label={t("update_downloading")}
      >
        <div className="upd-fill" style={{ width: known ? `${Math.max(2, shown)}%` : "40%" }} />
      </div>

      <div className="mt-2 flex items-center justify-between gap-3 text-[12px] text-slate-400">
        <bdi dir="ltr" className="tabular-nums text-slate-200">
          {update.total > 0 || loaded > 0 ? formatProgress(loaded, update.total, lang) : ""}
        </bdi>
        {update.speed > 0 && update.state === "downloading" && !update.retrying && !update.offline && (
          <bdi dir="ltr" className="tabular-nums">
            {formatSpeed(update.speed, lang)}
          </bdi>
        )}
      </div>
    </div>
  );
}

export function UpdateScreen({ t, lang, update, theme }: Props) {
  const checking = update.state === "checking";
  const installing = update.state === "installing" || update.state === "ready";
  const canSkip = update.state === "downloading" && (update.attempt >= 2 || update.offline);

  const title = checking ? t("update_checking") : installing ? t("update_installing") : t("update_title");
  const note = update.offline ? t("update_offline") : update.retrying ? t("update_retrying") : null;

  return (
    <div className="fixed inset-0 z-[100] overflow-y-auto overflow-x-hidden" role="dialog" aria-modal="true" aria-live="polite" aria-label={title}>
      <div className="menu-bg" aria-hidden />
      <div className="relative z-10 mx-auto flex min-h-full w-full max-w-md flex-col items-center justify-center gap-5 px-5 py-6">
        {checking ? (
          <div className="flex flex-col items-center gap-5 rise">
            <Emblem size={150} />
            <Wordmark className="text-2xl" />
            <div className="flex items-center gap-2 text-sm text-slate-300">
              <span className="spinner" />
              {title}
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 rise">
              <Emblem size={64} />
              <div className="flex flex-col">
                <Wordmark className="text-lg" />
                <span className="text-[13px] font-semibold text-slate-300">{title}</span>
              </div>
            </div>

            <div className="glass-panel w-full rise rise-1">
              <Progress t={t} lang={lang} update={update} />
              {note && (
                <div className={`mt-3 flex items-center gap-2 rounded-lg px-3 py-2 text-[12px] ${update.offline ? "bg-amber-400/10 text-amber-200" : "bg-sky-400/10 text-sky-200"}`}>
                  <span className="spinner spinner-sm" />
                  {note}
                </div>
              )}
            </div>

            <div className="w-full rise rise-2">
              <div className="mb-2 flex items-center gap-2 text-[11px] text-slate-400">
                <span className="h-px flex-1 bg-gradient-to-r from-transparent to-amber-400/30" />
                {t("update_while")}
                <span className="h-px flex-1 bg-gradient-to-l from-transparent to-amber-400/30" />
              </div>
              <div className="mx-auto" style={{ maxWidth: "min(100%, 340px, 46dvh)" }}>
                <ChessShowcase running={update.state === "downloading" || update.state === "installing"} lang={lang} theme={theme} />
              </div>
            </div>

            <p className="rise rise-3 text-center text-[11px] leading-relaxed text-slate-500">{t("update_background")}</p>

            {canSkip && (
              <button
                onClick={update.skip}
                className="rise rounded-full border border-white/15 px-4 py-2 text-xs font-bold text-slate-200 hover:bg-white/10"
              >
                {t("update_skip")}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
