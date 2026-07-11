"use client";

import { useEffect, useRef } from "react";
import { useReducedMotion } from "framer-motion";

/**
 * The hero's photographic background + legibility scrim, with a subtle
 * mouse-glide parallax: the photo drifts a few pixels as the pointer moves
 * across the hero. The image is scaled slightly so its edges never reveal.
 * Static for anyone who prefers reduced motion.
 */
export function HeroBackdrop() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();

  useEffect(() => {
    if (reduce) return;
    const wrap = wrapRef.current;
    const img = imgRef.current;
    const section = wrap?.parentElement; // the hero <section>
    if (!wrap || !img || !section) return;

    let raf = 0;
    const onMove = (e: PointerEvent) => {
      const r = section.getBoundingClientRect();
      const nx = (e.clientX - r.left) / r.width - 0.5; // -0.5 … 0.5
      const ny = (e.clientY - r.top) / r.height - 0.5;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        img.style.transform = `scale(1.06) translate(${(-nx * 14).toFixed(1)}px, ${(-ny * 10).toFixed(1)}px)`;
      });
    };
    const onLeave = () => {
      cancelAnimationFrame(raf);
      img.style.transform = "scale(1.06) translate(0px, 0px)";
    };

    section.addEventListener("pointermove", onMove);
    section.addEventListener("pointerleave", onLeave);
    return () => {
      section.removeEventListener("pointermove", onMove);
      section.removeEventListener("pointerleave", onLeave);
      cancelAnimationFrame(raf);
    };
  }, [reduce]);

  return (
    <div
      ref={wrapRef}
      aria-hidden="true"
      className="absolute inset-0 -z-10 overflow-hidden bg-ink"
    >
      {/* Photo — save the wide pylon-sunset shot to web/public/hero-pylons.jpg.
          Falls back to the dark ink colour behind. */}
      <div
        ref={imgRef}
        className="absolute inset-0 bg-cover bg-center will-change-transform"
        style={{
          backgroundImage: "url(/hero-pylons.jpg)",
          transform: "scale(1.06)",
          transition: "transform 0.25s ease-out",
        }}
      />
      {/* Legibility scrim: dark on the left/bottom, clearing toward the right */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(90deg, rgba(23,17,15,0.94) 0%, rgba(23,17,15,0.72) 38%, rgba(23,17,15,0.28) 72%, rgba(23,17,15,0.12) 100%), linear-gradient(0deg, rgba(23,17,15,0.6) 0%, rgba(23,17,15,0) 45%)",
        }}
      />
    </div>
  );
}
