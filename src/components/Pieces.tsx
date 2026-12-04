import { useId, type CSSProperties, type ReactElement } from "react";

/**
 * UNBEATEN piece set – hand-drawn SVG, 45×45 grid.
 *  • No crosses anywhere: the King is crowned with an Islamic crescent & star,
 *    the Bishop is an onion-dome (qubba) with a finial.
 *  • Gradients are scoped per-instance (useId) so they never clash.
 */
export type PieceType = "p" | "n" | "b" | "r" | "q" | "k";
export type PieceColor = "w" | "b";

const PALETTE = {
  w: { hi: "#ffffff", mid: "#f3e7c9", lo: "#c9b27a", stroke: "#4a3a1a", accent: "#b88a1e", shine: "rgba(255,255,255,0.75)" },
  b: { hi: "#6b7686", mid: "#2f3744", lo: "#10141b", stroke: "#000000", accent: "#e0b34a", shine: "rgba(255,255,255,0.28)" },
} as const;

/** shared plinth under every piece */
const BASE = "M9 39.5 Q9 36.5 12 36.5 H33 Q36 36.5 36 39.5 V41 H9 Z";

const SHAPES: Record<PieceType, { body: string; extra?: (c: PieceColor) => ReactElement }> = {
  // pawn
  p: {
    body: "M22.5 8.4 A4.6 4.6 0 1 1 22.49 8.4 Z M18.2 19.2 H26.8 L25.8 21.8 H19.2 Z M19.4 21.8 Q18.6 27.4 15.2 36.5 H29.8 Q26.4 27.4 25.6 21.8 Z",
    extra: (c) => <path d="M20.6 10.6 Q21 9.4 22.4 9" fill="none" stroke={PALETTE[c].shine} strokeWidth="1.2" strokeLinecap="round" />,
  },
  // rook
  r: {
    body: "M12 12 H16.2 V15 H19.6 V12 H25.4 V15 H28.8 V12 H33 V19 L30 21.4 V31 L33 34.2 V36.5 H12 V34.2 L15 31 V21.4 L12 19 Z",
  },
  // knight
  n: {
    body: "M13.5 36.5 C13.2 30.5 15.6 26.6 19.4 23.6 C21.6 21.8 21.4 20.4 19.2 20.6 C17.6 20.8 16.2 22.6 14 23.6 C12.6 24.2 11.2 23 11 21.6 C10.8 19.8 14.4 15.6 16.2 13.6 C17 12.6 17.6 11.6 17.4 10.2 C19.4 10.8 20.6 11.8 21.4 12.8 C22.4 10.4 23.8 9 24.6 8.6 C24.6 10 24.8 11 25.6 12 C30.6 13.6 34 19.2 34 26.4 C34 30.6 33 33.8 32.6 36.5 Z",
    extra: (c) => (
      <g>
        <circle cx="19.6" cy="16.6" r="1.25" fill={c === "w" ? "#2a2010" : "#f3e7c9"} />
        <path d="M12.4 22.2 Q13.4 23.4 14.6 22.8" fill="none" stroke={c === "w" ? "#4a3a1a" : "#c9b27a"} strokeWidth="0.9" strokeLinecap="round" />
        <path d="M24.8 13.6 Q28.4 16.6 29.4 22.8" fill="none" stroke={PALETTE[c].shine} strokeWidth="1.3" strokeLinecap="round" />
      </g>
    ),
  },
  // bishop – onion dome
  b: {
    body: "M22.5 6.6 A2 2 0 1 1 22.49 6.6 Z M22.5 10 C25.8 13.6 31 17.6 28.6 23.6 C27.8 25.4 26.4 26.6 25.4 27.6 H28.8 L30.2 36.5 H14.8 L16.2 27.6 H19.6 C18.6 26.6 17.2 25.4 16.4 23.6 C14 17.6 19.2 13.6 22.5 10 Z",
    extra: (c) => (
      <g fill="none" strokeLinecap="round">
        <path d="M19.4 25.6 Q22.5 28 25.6 25.6" stroke={PALETTE[c].accent} strokeWidth="1.3" />
        <path d="M20.6 15.4 Q18.4 19 19.4 22.2" stroke={PALETTE[c].shine} strokeWidth="1.3" />
      </g>
    ),
  },
  // queen
  q: {
    body: "M9.6 13.2 A2 2 0 1 1 9.59 13.2 Z M17 9.6 A2 2 0 1 1 16.99 9.6 Z M22.5 8.4 A2 2 0 1 1 22.49 8.4 Z M28 9.6 A2 2 0 1 1 27.99 9.6 Z M35.4 13.2 A2 2 0 1 1 35.39 13.2 Z M10.2 16.4 L15.6 27.8 L17.6 13.6 L20.4 25.8 L22.5 12 L24.6 25.8 L27.4 13.6 L29.4 27.8 L34.8 16.4 L33.2 32 Q33.8 34.2 34.6 36.5 H10.4 Q11.2 34.2 11.8 32 Z",
    extra: (c) => <path d="M13 32.4 Q22.5 34.6 32 32.4" fill="none" stroke={PALETTE[c].accent} strokeWidth="1.2" strokeLinecap="round" />,
  },
  // king – crescent & star crown (no cross)
  k: {
    body: "M21.3 15.6 H23.7 V19 H21.3 Z M15 36.5 Q15.4 30.8 18 26.8 L17 23.6 Q17 19.8 22.5 18.4 Q28 19.8 28 23.6 L27 26.8 Q29.6 30.8 30 36.5 Z",
    extra: (c) => (
      <g>
        <path
          d="M17.76 6 A6.2 6.2 0 1 0 27.24 6 A5 5 0 1 1 17.76 6 Z"
          fill={PALETTE[c].accent}
          stroke={PALETTE[c].stroke}
          strokeWidth="1.05"
          strokeLinejoin="round"
        />
        <path
          d="M22.5 5.6 l0.75 1.75 1.9 .17 -1.45 1.25 .45 1.85 -1.65 -1 -1.65 1 .45 -1.85 -1.45 -1.25 1.9 -.17 Z"
          fill={PALETTE[c].accent}
          stroke={PALETTE[c].stroke}
          strokeWidth="0.6"
          strokeLinejoin="round"
        />
        <path d="M16.4 26.8 H28.6 L29.2 29.2 H15.8 Z" fill={PALETTE[c].accent} fillOpacity="0.9" stroke={PALETTE[c].stroke} strokeWidth="0.8" strokeLinejoin="round" />
        <path d="M19.6 22.6 Q22.5 20.6 25.4 22.6" fill="none" stroke={PALETTE[c].shine} strokeWidth="1.1" strokeLinecap="round" />
      </g>
    ),
  },
};

export function PieceSvg({
  type,
  color,
  size = 45,
  style,
  className,
}: {
  type: PieceType;
  color: PieceColor;
  size?: number | string;
  style?: CSSProperties;
  className?: string;
}) {
  const id = useId().replace(/:/g, "");
  const p = PALETTE[color];
  const shape = SHAPES[type];
  return (
    <svg viewBox="0 0 45 45" width={size} height={size} style={style} className={className} aria-hidden>
      <defs>
        <linearGradient id={`g${id}`} x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor={p.hi} />
          <stop offset="0.45" stopColor={p.mid} />
          <stop offset="1" stopColor={p.lo} />
        </linearGradient>
        <filter id={`s${id}`} x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="1.2" stdDeviation="0.9" floodColor="#000" floodOpacity="0.45" />
        </filter>
      </defs>
      <g filter={`url(#s${id})`} fill={`url(#g${id})`} stroke={p.stroke} strokeWidth="1.15" strokeLinejoin="round" strokeLinecap="round">
        <path d={shape.body} fillRule="nonzero" />
        <path d={BASE} />
      </g>
      {/* rim light */}
      <path d="M12.4 37.7 H32.6" stroke={p.shine} strokeWidth="0.8" strokeLinecap="round" fill="none" />
      {shape.extra?.(color)}
    </svg>
  );
}

type RenderFn = (props?: { fill?: string; svgStyle?: CSSProperties }) => ReactElement;

/** Object accepted by react-chessboard's `pieces` option */
export const CUSTOM_PIECES: Record<string, RenderFn> = (() => {
  const out: Record<string, RenderFn> = {};
  (["w", "b"] as const).forEach((c) =>
    (["p", "n", "b", "r", "q", "k"] as const).forEach((t) => {
      out[`${c}${t.toUpperCase()}`] = (props) => <PieceSvg type={t} color={c} size="100%" style={props?.svgStyle} />;
    }),
  );
  return out;
})();
