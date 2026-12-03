import { useId } from "react";

// The Kleari K, from apps/desktop/src-tauri/icons/kleari-k.svg (the source of truth): five angular
// ribbons filled by one top-to-bottom blue gradient. Its colours are fixed and never recoloured.

const RIBBONS = [
  "M 89 638 L 239 789 L 345 789 L 142 586 Z",
  "M 485 244 L 184 544 L 428 789 L 534 789 L 288 543 L 288 541 L 535 294 Z",
  "M 396 147 L 0 542 L 53 595 L 448 200 Z",
  "M 135 134 L 133 136 L 134 328 L 209 253 L 208 207 Z",
  "M 1 0 L 0 462 L 75 387 L 75 74 Z",
];

/** The Kleari K symbol; `size` is its height in px. */
export function KMark({ size = 36 }: { size?: number }) {
  const id = `k${useId().replace(/:/g, "")}`;
  return (
    <svg width={Math.round((size * 536) / 790)} height={size} viewBox="0 0 536 790" aria-hidden="true" focusable="false" style={{ display: "block", flexShrink: 0 }}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#59C7F0" />
          <stop offset="48%" stopColor="#3997EC" />
          <stop offset="100%" stopColor="#2360E4" />
        </linearGradient>
      </defs>
      <g fill={`url(#${id})`} fillRule="evenodd">
        {RIBBONS.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
    </svg>
  );
}

/** "Kleari", filled by the wordmark gradient. */
export function Wordmark({ className = "v2-wordmark" }: { className?: string }) {
  return (
    <span className={className}>
      <span className="v2-wordmark-fill">Kleari</span>
    </span>
  );
}
