/**
 * The Amidly mark: two strokes (one per side of a deal) leaning in to meet at the top, forming an "A",
 * with a dot where they settle. Used as the site icon and, recoloured per agent, as every agent's icon.
 */
export const MARK_PATHS = { left: "M6.5 26.5 16 5.5", right: "M25.5 26.5 16 5.5", dot: { cx: 16, cy: 19.6, r: 2.9 } };

export function BrandMark({ size = 24, className, left = "#2B44FF", right = "#E5142E", dot = "currentColor" }: { size?: number; className?: string; left?: string; right?: string; dot?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden fill="none">
      <path d={MARK_PATHS.left} stroke={left} strokeWidth="4.6" strokeLinecap="round" />
      <path d={MARK_PATHS.right} stroke={right} strokeWidth="4.6" strokeLinecap="round" />
      <circle {...MARK_PATHS.dot} fill={dot} />
    </svg>
  );
}
