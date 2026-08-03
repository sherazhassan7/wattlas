"use client";

import { useEffect, useState } from "react";

/**
 * True below Tailwind's `sm` breakpoint (640px).
 *
 * The map overlays need real state rather than CSS alone: on a phone they stop
 * being panels floating over the map and become sheets that open and close, so
 * the component has to know which mode it is in. Starts `false` so the server
 * render matches the desktop markup, then corrects on mount.
 */
export function useIsNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  return narrow;
}
