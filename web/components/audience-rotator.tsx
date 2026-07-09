"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

/**
 * "Built for {word}" where the audience word cycles every couple of seconds.
 * The words stack in one grid cell so the swap crossfades/slides without the
 * line collapsing. Reduced motion shows a plain joined list instead.
 */
export function AudienceRotator({ items }: { items: string[] }) {
  const reduce = useReducedMotion();
  const [i, setI] = useState(0);

  useEffect(() => {
    if (reduce || items.length < 2) return;
    const id = setInterval(() => setI((n) => (n + 1) % items.length), 2200);
    return () => clearInterval(id);
  }, [reduce, items.length]);

  if (reduce) {
    const list =
      items.length > 1
        ? items.slice(0, -1).join(", ") + " and " + items[items.length - 1]
        : items[0];
    return (
      <div className="text-center">
        <p className="font-display text-3xl font-semibold text-fg sm:text-4xl lg:text-5xl">
          Built for {list.toLowerCase()}
        </p>
        <p className="mt-3 text-base text-muted">
          …and anyone trying to make sense of the grid.
        </p>
      </div>
    );
  }

  return (
    <div className="text-center">
      <p className="font-display text-3xl font-semibold text-fg sm:text-4xl lg:text-5xl">
        Built for{" "}
        <span className="inline-grid align-baseline">
          {/* Invisible sizers reserve the widest word's width so the centred
              line never reflows — "Built for" stays put as the word changes. */}
          {items.map((it) => (
            <span
              key={it}
              aria-hidden="true"
              className="invisible col-start-1 row-start-1 whitespace-nowrap"
            >
              {it.toLowerCase()}
            </span>
          ))}
          <AnimatePresence initial={false}>
            <motion.span
              key={items[i]}
              className="col-start-1 row-start-1 whitespace-nowrap text-amber"
              initial={{ opacity: 0, y: "0.4em" }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: "-0.4em" }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            >
              {items[i].toLowerCase()}
            </motion.span>
          </AnimatePresence>
        </span>
      </p>
      <p className="mt-3 text-base text-muted">
        …and anyone trying to make sense of the grid.
      </p>
    </div>
  );
}
