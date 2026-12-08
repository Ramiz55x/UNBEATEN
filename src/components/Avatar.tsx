import { PieceSvg } from "./Pieces";

interface Props {
  /** JPEG data-URL; empty = the default chess pawn */
  src?: string | null;
  size?: number;
  className?: string;
}

/** Player picture. Every player starts with a chess pawn until a photo is chosen. */
export function Avatar({ src, size = 36, className = "" }: Props) {
  return (
    <div
      className={`flex shrink-0 items-center justify-center overflow-hidden bg-gradient-to-br from-slate-700/70 to-slate-900/80 ring-1 ring-white/15 ${className}`}
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.28) }}
    >
      {src ? (
        <img src={src} alt="" width={size} height={size} draggable={false} className="h-full w-full object-cover" />
      ) : (
        <PieceSvg type="p" color="w" size={Math.round(size * 0.82)} />
      )}
    </div>
  );
}
