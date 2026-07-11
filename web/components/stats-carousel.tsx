"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

type Stat = { value: string; unit: string; label: string; note: string };

/**
 * The headline numbers as one large, centred figure that rotates through the
 * set (like the "Built for…" rotator). Dots below let you jump to any stat so
 * nothing is hidden. Reduced motion falls back to the static 4-up row.
 */
export function StatsCarousel({ items }: { items: Stat[] }) {
  const reduce = useReducedMotion();
  const [i, setI] = useState(0);

  useEffect(() => {
    if (reduce || items.length < 2) return;
    const id = setInterval(() => setI((n) => (n + 1) % items.length), 3200);
    return () => clearInterval(id);
  }, [reduce, items.length]);

  if (reduce) {
    return (
      <div className="grid grid-cols-2 gap-8 text-center lg:grid-cols-4">
        {items.map((s) => (
          <div key={s.label} className="flex flex-col items-center">
            <div className="flex items-baseline gap-1.5">
              <span className="tabular-nums text-4xl font-medium text-fg">
                {s.value}
              </span>
              <span className="tabular-nums text-sm text-amber">{s.unit}</span>
            </div>
            <p className="mt-2 text-sm text-muted">{s.label}</p>
            <span className="pill mt-3">{s.note}</span>
          </div>
        ))}
      </div>
    );
  }

  const s = items[i];

  return (
    <div className="flex flex-col items-center">
      {/* Stacked in one cell so the rotating figure never shifts the layout */}
      <div className="grid min-h-[9.5rem] w-full place-items-center">
        <AnimatePresence initial={false} mode="wait">
          <motion.div
            key={s.label}
            className="col-start-1 row-start-1 flex flex-col items-center"
            initial={{ opacity: 0, y: "0.5em" }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: "-0.5em" }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="flex items-baseline gap-2">
              <span className="tabular-nums text-6xl font-medium leading-none text-fg sm:text-7xl">
                {s.value}
              </span>
              <span className="tabular-nums text-2xl text-amber">{s.unit}</span>
            </div>
            <p className="mt-4 text-base text-muted">{s.label}</p>
            <span className="pill mt-4">{s.note}</span>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Dot controls — jump to any stat and restart the timer */}
      <div className="mt-8 flex items-center gap-2.5">
        {items.map((it, n) => (
          <button
            key={it.label}
            type="button"
            aria-label={`Show ${it.label}`}
            aria-current={n === i}
            onClick={() => setI(n)}
            className={`h-2 rounded-full transition-all ${
              n === i ? "w-6 bg-amber" : "w-2 bg-line hover:bg-faint"
            }`}
          />
        ))}
      </div>
    </div>
  );
}
