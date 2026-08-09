'use client';

import { useEffect, useState } from 'react';

/**
 * True once the viewport is wide enough for the two-column layout.
 *
 * A media query would hide the chat column with CSS, which is cheaper to write
 * and wrong: the component would still mount, still read session storage, and
 * still ship its JavaScript to a 360px phone on a slow connection. Mobile is
 * the primary case here, so the second column is not built at all until there
 * is room for it.
 *
 * Starts false on the server and on the first client render, then corrects
 * itself. Guessing wide during hydration would mismatch, and guessing wrong
 * toward "narrow" costs one frame on a desktop rather than a payload on a
 * phone.
 */
export function useIsWide(query = '(min-width: 60rem)'): boolean {
  const [wide, setWide] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(query);
    const update = () => setWide(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [query]);

  return wide;
}
