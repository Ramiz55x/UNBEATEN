/** rook silhouette (small brand mark) */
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

/** Hero emblem: the game icon itself */
export function Emblem({ size = 120 }: { size?: number }) {
  return (
    <div className="emblem" style={{ width: size, height: size }}>
      <img className="emblem-img" src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" draggable={false} />
    </div>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span dir="ltr" className={`wordmark font-black tracking-[0.24em] ${className}`}>
      UNBEATEN
    </span>
  );
}
