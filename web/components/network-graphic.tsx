/**
 * Decorative animated grid-network motif built from the Wattlas mark.
 * Pure SVG/CSS (no JS) so it is cheap and respects reduced-motion via globals.css.
 * Marked aria-hidden — it is purely decorative.
 */
export function NetworkGraphic({ className = "" }: { className?: string }) {
  const nodes = [
    { x: 50, y: 12 },
    { x: 86, y: 38 },
    { x: 72, y: 81 },
    { x: 28, y: 81 },
    { x: 14, y: 38 },
  ];
  const center = { x: 50, y: 50 };

  return (
    <svg
      viewBox="0 0 100 100"
      className={className}
      aria-hidden="true"
      role="presentation"
    >
      {/* outer ring */}
      <polygon
        points="50,12 86,38 72,81 28,81 14,38"
        fill="none"
        stroke="#F97316"
        strokeOpacity="0.5"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* animated energy spokes (dashed, flowing) */}
      <g stroke="#F97316" strokeWidth="1.2" strokeLinecap="round">
        {nodes.map((n, i) => (
          <line
            key={i}
            x1={center.x}
            y1={center.y}
            x2={n.x}
            y2={n.y}
            strokeDasharray="3 5"
            className="animate-dash"
            style={{ animationDelay: `${i * 0.18}s` }}
          />
        ))}
      </g>
      {/* nodes (gently pulsing) */}
      <g fill="#F97316">
        {nodes.map((n, i) => (
          <circle
            key={i}
            cx={n.x}
            cy={n.y}
            r="3"
            className="animate-pulse-node"
            style={{ animationDelay: `${i * 0.3}s` }}
          />
        ))}
        <circle cx={center.x} cy={center.y} r="4.5" />
      </g>
    </svg>
  );
}
