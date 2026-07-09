/**
 * Decorative line-art of two transmission towers with cables strung between
 * them and a current that flows along the conductors. Pure SVG/CSS (no JS) so
 * it's cheap; the flow uses the shared `animate-dash` keyframe and is disabled
 * under prefers-reduced-motion via globals.css. Cool Wattlas palette, aria-hidden.
 */

// One lattice tower centred on `cx`. Structure only — cables live separately.
function tower(cx: number) {
  const ground = 150;
  const topY = 34;
  const waistY = 96;
  const waistHalf = 5;
  const baseHalf = 20;
  const topHalf = 3;
  const midY = 123;
  const midHalf = 12.5;
  const armUpperY = 50;
  const armUpperHalf = 26;
  const armLowerY = 68;
  const armLowerHalf = 21;

  const frame = [
    // legs + body verticals + waist tie + top cap
    `M ${cx - baseHalf} ${ground} L ${cx - waistHalf} ${waistY} L ${cx - topHalf} ${topY}`,
    `M ${cx + baseHalf} ${ground} L ${cx + waistHalf} ${waistY} L ${cx + topHalf} ${topY}`,
    `M ${cx - waistHalf} ${waistY} L ${cx + waistHalf} ${waistY}`,
    `M ${cx - topHalf} ${topY} L ${cx + topHalf} ${topY}`,
    // cross-arms
    `M ${cx - armUpperHalf} ${armUpperY} L ${cx + armUpperHalf} ${armUpperY}`,
    `M ${cx - armLowerHalf} ${armLowerY} L ${cx + armLowerHalf} ${armLowerY}`,
  ].join(" ");

  const brace = [
    // lower lattice X
    `M ${cx - baseHalf} ${ground} L ${cx + midHalf} ${midY}`,
    `M ${cx + baseHalf} ${ground} L ${cx - midHalf} ${midY}`,
    `M ${cx - midHalf} ${midY} L ${cx + waistHalf} ${waistY}`,
    `M ${cx + midHalf} ${midY} L ${cx - waistHalf} ${waistY}`,
    `M ${cx - midHalf} ${midY} L ${cx + midHalf} ${midY}`,
    // arm braces
    `M ${cx} 44 L ${cx - armUpperHalf} ${armUpperY}`,
    `M ${cx} 44 L ${cx + armUpperHalf} ${armUpperY}`,
    `M ${cx} 60 L ${cx - armLowerHalf} ${armLowerY}`,
    `M ${cx} 60 L ${cx + armLowerHalf} ${armLowerY}`,
    // insulator ticks
    `M ${cx - armUpperHalf} ${armUpperY} L ${cx - armUpperHalf} ${armUpperY + 5}`,
    `M ${cx + armUpperHalf} ${armUpperY} L ${cx + armUpperHalf} ${armUpperY + 5}`,
    `M ${cx - armLowerHalf} ${armLowerY} L ${cx - armLowerHalf} ${armLowerY + 5}`,
    `M ${cx + armLowerHalf} ${armLowerY} L ${cx + armLowerHalf} ${armLowerY + 5}`,
  ].join(" ");

  return (
    <g key={cx}>
      <path
        d={frame}
        fill="none"
        stroke="#8B95A7"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={brace}
        fill="none"
        stroke="#8B95A7"
        strokeOpacity="0.6"
        strokeWidth="1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* tip beacon, gently pulsing */}
      <circle
        cx={cx}
        cy={topY}
        r="2.4"
        fill="#F97316"
        className="animate-pulse-node"
        style={{ transformBox: "fill-box", transformOrigin: "center" }}
      />
    </g>
  );
}

// A sagging cable between two points at the same height.
const cable = (x1: number, x2: number, y: number, sag: number) =>
  `M ${x1} ${y} Q ${(x1 + x2) / 2} ${y + sag} ${x2} ${y}`;

export function PylonsGraphic({ className = "" }: { className?: string }) {
  const t1 = 62;
  const t2 = 178;

  // conductor spans: [leftOffset..leftOffset] pairs across the two towers
  const conductors = [
    { x1: t1 - 26, x2: t2 - 26, y: 55, sag: 16 },
    { x1: t1 + 26, x2: t2 + 26, y: 55, sag: 16 },
    { x1: t1 - 21, x2: t2 - 21, y: 73, sag: 20 },
    { x1: t1 + 21, x2: t2 + 21, y: 73, sag: 20 },
  ];

  return (
    <svg
      viewBox="0 0 240 160"
      className={className}
      aria-hidden="true"
      role="presentation"
    >
      {/* ground line */}
      <line
        x1="8"
        y1="150"
        x2="232"
        y2="150"
        stroke="#EAE1DA"
        strokeWidth="1.4"
        strokeLinecap="round"
      />

      {/* base cables (behind the towers) */}
      <g fill="none" stroke="#C2410C" strokeOpacity="0.5" strokeWidth="1.2">
        <path d={cable(t1, t2, 34, 10)} />
        {conductors.map((c, i) => (
          <path key={i} d={cable(c.x1, c.x2, c.y, c.sag)} />
        ))}
      </g>

      {/* towers */}
      {[t1, t2].map((cx) => tower(cx))}

      {/* flowing current along the conductors */}
      <g
        fill="none"
        stroke="#F59E0B"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeDasharray="3 9"
      >
        {conductors.map((c, i) => (
          <path
            key={i}
            d={cable(c.x1, c.x2, c.y, c.sag)}
            className="animate-dash"
            style={{ animationDelay: `${i * 0.25}s` }}
          />
        ))}
      </g>
    </svg>
  );
}
