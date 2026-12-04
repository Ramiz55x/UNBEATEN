import { PieceSvg } from "./Pieces";

/** rook silhouette (used as the small brand mark) */
export function RookMark({ size = 64, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="300 200 424 620" className={className} aria-hidden>
      <g fill="currentColor">
        <path d="M364 213 H427 V272 H489 V213 H546 V272 H598 V213 H660 V330 Q660 340 650 340 H374 Q364 340 364 330 Z" />
        <polygon points="380,363 644,363 613,410 409,410" />
        <polygon points="409,410 613,410 660,742 363,742" />
        <path d="M311 810 V775 Q311 764 322 764 H702 Q713 764 713 775 V810 Z" />
      </g>
    </svg>
  );
}

/** gold crescent + star */
export function CrescentMark({ size = 24, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden>
      <path d="M15.6 3.1A9 9 0 1 0 15.6 20.9 7.4 7.4 0 1 1 15.6 3.1Z" fill="currentColor" />
      <path d="m18.4 7.2.7 1.7 1.8.15-1.4 1.2.45 1.8-1.55-.97-1.55.97.45-1.8-1.4-1.2 1.8-.15Z" fill="currentColor" />
    </svg>
  );
}

/** Eight-pointed Islamic star (khatam) – decorative divider / emblem frame */
export function Khatam({ size = 120, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="-50 -50 100 100" className={className} aria-hidden>
      <g fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round">
        <rect x="-30" y="-30" width="60" height="60" />
        <rect x="-30" y="-30" width="60" height="60" transform="rotate(45)" />
        <circle r="22" opacity=".55" />
        <circle r="41" opacity=".3" />
      </g>
    </svg>
  );
}

/** Hero emblem: the crowned King on a khatam */
export function Emblem({ size = 150 }: { size?: number }) {
  return (
    <div className="emblem" style={{ width: size, height: size }}>
      <Khatam size={size} className="emblem-star" />
      <div className="emblem-piece">
        <PieceSvg type="k" color="w" size={size * 0.62} />
      </div>
    </div>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span dir="ltr" className={`wordmark font-black tracking-[0.28em] ${className}`}>
      UNBEATEN
    </span>
  );
}
