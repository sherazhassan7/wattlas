"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

/**
 * The audience word, cycling. The words stack in one grid cell so the swap
 * crossfades without the line collapsing; reduced motion shows a plain joined
 * list instead.
 *
 * `before` and `after` rather than a hardcoded "Built for": the sentence
 * inverts in Urdu, where the audience word leads and the verb phrase trails
 * ("محققین کے لیے بنایا گیا"). A fixed prefix would have forced the Urdu into
 * English word order, which is the exact failure mode this translation was
 * meant to avoid.
 */
export function AudienceRotator({
  items,
  before,
  after,
  and,
  note,
}: {
  items: string[];
  before: string;
  after: string;
  and: string;
  note: string;
}) {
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
        ? `${items.slice(0, -1).join(", ")} ${and} ${items[items.length - 1]}`
        : items[0];
    return (
      <div className="text-center">
        <p className="font-display text-3xl font-semibold text-fg sm:text-4xl lg:text-5xl">
          {before}
          {list.toLowerCase()}
          {after}
        </p>
        <p className="mt-3 text-base text-muted">{note}</p>
      </div>
    );
  }

  return (
    <div className="text-center">
      <p className="font-display text-3xl font-semibold text-fg sm:text-4xl lg:text-5xl">
        {before}
        <span className="inline-grid align-baseline">
          {/* Invisible sizers reserve the widest word's width so the centred
              line never reflows — the fixed half stays put as the word changes. */}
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
        {after}
      </p>
      <p className="mt-3 text-base text-muted">{note}</p>
    </div>
  );
}
