import type { Lang } from "./i18n";

const UNITS = {
  ar: ["بايت", "كيلوبايت", "ميغابايت", "غيغابايت"],
  en: ["B", "KB", "MB", "GB"],
} as const;

/** index of the unit that suits a byte count (1 KB = 1024 B) */
export function unitIndex(bytes: number): number {
  if (!Number.isFinite(bytes) || bytes < 1024) return 0;
  return Math.min(3, Math.floor(Math.log(bytes) / Math.log(1024)));
}

function num(bytes: number, unit: number): string {
  const v = bytes / 1024 ** unit;
  if (unit === 0) return String(Math.round(v));
  if (unit === 1) return v >= 100 ? String(Math.round(v)) : v.toFixed(v >= 10 ? 0 : 1).replace(/\.0$/, "");
  return v.toFixed(2);
}

/** "55 KB / 500 KB" – both numbers use the unit of the total so they line up */
export function formatProgress(loaded: number, total: number, lang: Lang): string {
  const l = Math.max(0, loaded);
  if (!total || total <= 0) return `${num(l, unitIndex(l))} ${UNITS[lang][unitIndex(l)]}`;
  const u = unitIndex(total);
  const done = Math.min(l, total);
  const unit = UNITS[lang][u];
  return `${num(done, u)} ${unit} / ${num(total, u)} ${unit}`;
}

export function formatSize(bytes: number, lang: Lang): string {
  const u = unitIndex(bytes);
  return `${num(bytes, u)} ${UNITS[lang][u]}`;
}

export function formatSpeed(bps: number, lang: Lang): string {
  return `${formatSize(bps, lang)}/${lang === "ar" ? "ث" : "s"}`;
}
