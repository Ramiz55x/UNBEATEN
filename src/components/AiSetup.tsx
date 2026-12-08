import { useState } from "react";
import { AI_MAX_ELO, AI_MIN_ELO, AI_STEP, clampElo, eloTier } from "../engine/levels";
import type { Lang, TKey } from "../lib/i18n";
import { sfx } from "../lib/sound";
import type { Side } from "../lib/storage";
import { IconClose, IconDice, IconPlay } from "./Icons";
import { PieceSvg } from "./Pieces";

interface Props {
  t: (k: TKey) => string;
  lang: Lang;
  /** remembered choices */
  initialSide: Side | "random";
  initialElo: number;
  onStart: (side: Side | "random", elo: number) => void;
  onClose: () => void;
}

/** "Play vs AI": pick your colour and the AI's ELO with a slider, then start. */
export function AiSetup({ t, initialSide, initialElo, onStart, onClose }: Props) {
  const [side, setSide] = useState<Side | "random">(initialSide);
  const [elo, setElo] = useState(() => clampElo(initialElo));
  const max = elo >= AI_MAX_ELO;
  const pct = ((elo - AI_MIN_ELO) / (AI_MAX_ELO - AI_MIN_ELO)) * 100;

  const change = (v: number) => {
    const next = clampElo(v);
    if (next !== elo) setElo(next);
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal modal-scroll" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={t("aiTitle")}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-lg font-extrabold text-white">{t("aiTitle")}</h3>
          <button className="icon-btn !h-9 !w-9" onClick={onClose} aria-label={t("close")}>
            <IconClose size={16} />
          </button>
        </div>

        {/* colour */}
        <h4 className="section-title">{t("chooseSide")}</h4>
        <div className="seg grid-cols-3">
          {(
            [
              ["w", t("white")],
              ["random", t("random")],
              ["b", t("black")],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              onClick={() => (sfx.click(), setSide(v))}
              className={`seg-item ${side === v ? "seg-item-active" : ""}`}
              aria-pressed={side === v}
            >
              {v === "random" ? <IconDice size={20} /> : <PieceSvg type="k" color={v} size={24} />}
              {label}
            </button>
          ))}
        </div>

        {/* ELO slider */}
        <h4 className="section-title mt-4">{t("aiStrength")}</h4>
        <div className="rounded-2xl border border-white/10 bg-black/25 px-3 pb-3 pt-2.5">
          <div className="flex flex-col items-center leading-none" dir="ltr">
            <span className="elo-value" aria-live="polite">
              {max ? "∞" : elo}
            </span>
            <span className="mt-1.5 text-[11px] font-bold uppercase tracking-widest text-sky-300/80">{max ? t("aiMax") : t(eloTier(elo) as TKey)}</span>
          </div>

          <div className="mt-3 flex items-center gap-2" dir="ltr">
            <button
              type="button"
              className="elo-step"
              onClick={() => (sfx.click(), change(elo - AI_STEP))}
              disabled={elo <= AI_MIN_ELO}
              aria-label="−"
            >
              −
            </button>
            <input
              type="range"
              className="elo-range"
              min={AI_MIN_ELO}
              max={AI_MAX_ELO}
              step={AI_STEP}
              value={elo}
              style={{ ["--p" as string]: `${pct}%` }}
              onChange={(e) => change(Number(e.target.value))}
              aria-label={t("aiStrength")}
              aria-valuetext={max ? t("aiMax") : String(elo)}
            />
            <button
              type="button"
              className="elo-step"
              onClick={() => (sfx.click(), change(elo + AI_STEP))}
              disabled={elo >= AI_MAX_ELO}
              aria-label="+"
            >
              +
            </button>
          </div>
          <div className="mt-1.5 flex justify-between px-1 text-[10px] font-semibold text-slate-500" dir="ltr">
            <span>{AI_MIN_ELO}</span>
            <span>∞</span>
          </div>
          <p className="mt-1 text-center text-[11px] text-slate-400">{t("aiHint")}</p>
        </div>

        <button onClick={() => (sfx.start(), onStart(side, elo))} className="play-btn mt-4">
          <IconPlay size={18} className="me-2" />
          {t("aiStart")}
          <span className="mx-2.5 opacity-50">·</span>
          <span className="opacity-90" dir="ltr">
            {max ? "∞" : elo}
          </span>
        </button>
      </div>
    </div>
  );
}
