"use client";

import { useEffect, useState } from "react";
import Link from "@/components/i18n/link";
import { usePathname } from "next/navigation";
import { stripLocale } from "@/lib/i18n/paths";
import { ArrowRight, X } from "lucide-react";

import BijliBaba from "@/components/bijli-baba";
import type { Common } from "@/lib/i18n/dictionaries/en/common";

/**
 * "Bijli Baba is here." Said once, to each browser.
 *
 * A launch announcement has one job and two ways to fail it. It fails by being
 * missed, and it fails by being in the way. So this is a bar rather than a
 * modal: nothing behind it is blocked, no focus is trapped, and the page can be
 * read and scrolled with it on screen. It just has to be seen once.
 *
 * WHERE IT SITS
 *
 * Bottom of the viewport, not the top. The top of every page here is a fixed
 * navigation bar over a full-bleed hero, so a banner there either covers the
 * nav or pushes the whole layout down by its own height.
 *
 * Right-aligned once there is room, because the landing page's own buttons sit
 * bottom left. Centred, it covered them outright on a 780px-tall window, which
 * is an ordinary laptop viewport: the announcement was sitting on top of
 * "Launch the console". Pushed right, it clears them at every height, and on a
 * phone it spans the width below a stacked hero where there is nothing to
 * cover.
 *
 * WHERE IT DOES NOT
 *
 * Anywhere under /bill. Announcing the bill assistant to somebody already using
 * the bill assistant is noise, and down there it would land on top of Baba's
 * own launcher button in the same corner.
 *
 * DISMISSAL LASTS THE SESSION, NOT FOREVER
 *
 * Session storage, deliberately, where the /bill welcome uses local storage.
 * The welcome dialog explains how a page works and is genuinely finished once
 * you have read it; this is an announcement about a new feature, and a launch
 * that is mentioned exactly once to each browser and never again is a launch
 * most people miss. Closing it clears it for as long as the tab is open, and
 * it returns the next time somebody comes back to the site.
 *
 * The cost of that choice is that it is seen more than once, which is why it
 * had to be a bar rather than a modal, and why it closes on one press.
 */

const SEEN_KEY = "wattlas.baba.announce.v1";

export function BabaBanner({ t }: { t: Common["banner"] }) {
  // Locale-stripped, or the "am I on /bill" test below misses /ur/bill and the
  // banner announces the bill assistant on top of the bill assistant.
  const pathname = stripLocale(usePathname());
  const [show, setShow] = useState(false);

  useEffect(() => {
    /* HIDE it here, do not merely decline to show it.
       Returning early only worked on a first load. Arriving from the home page
       by client-side navigation, `show` was already true from the previous
       route and nothing took it back down, so the banner announcing the bill
       assistant sat on top of the bill assistant, in the same corner as Baba's
       own launcher. */
    if (pathname?.startsWith("/bill")) {
      setShow(false);
      return;
    }
    let seen = true;
    try {
      seen = window.sessionStorage.getItem(SEEN_KEY) !== null;
    } catch {
      // Storage blocked, so we cannot tell whether they have closed it. Staying
      // quiet is the safe half of that guess: the alternative is a bar that
      // comes back on every single page navigation and cannot be got rid of.
      seen = true;
    }
    if (!seen) setShow(true);
  }, [pathname]);

  if (!show) return null;

  function dismiss() {
    try {
      window.sessionStorage.setItem(SEEN_KEY, String(Date.now()));
    } catch {
      // Nothing to do. It reappears on the next navigation, which is worse than
      // intended but not broken.
    }
    setShow(false);
  }

  return (
    <div
      role="region"
      aria-label={t.region}
      className="baba-banner pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex justify-center px-3 pb-3 sm:justify-end sm:px-5 sm:pb-5"
    >
      <div className="pointer-events-auto flex w-full max-w-2xl items-center gap-3 rounded-xl border border-amber/45 bg-panel/95 px-3 py-2.5 shadow-panel backdrop-blur-sm sm:gap-4 sm:px-4 sm:py-3">
        <BijliBaba mood="pleased" size={44} />

        {/* A title line and a sentence, not one paragraph flowed around a chip.
            As a single run of text the chip and the name became words in the
            sentence, and on a 390px screen it broke into five ragged lines. */}
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <span className="rounded-[4px] bg-amber/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em] text-amber-dark">
              {t.tag}
            </span>
            <span className="font-baba text-lg leading-none text-fg">
              {t.name}
            </span>
            <span className="text-sm font-semibold text-fg">{t.isHere}</span>
          </p>
          <p className="mt-1 text-sm leading-snug text-muted">
            {t.line}
          </p>
        </div>

        <Link
          href="/bill"
          onClick={dismiss}
          /* Shown at every width. Hiding it on a phone left the bar announcing
             something with no way to go and try it, which is most of the point. */
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-amber-dark px-2.5 py-2 text-sm font-semibold text-amber-on transition-colors hover:brightness-110 sm:px-3.5"
        >
          {t.tryIt}
          <ArrowRight className="rtl:-scale-x-100 h-4 w-4" />
        </Link>

        <button
          type="button"
          onClick={dismiss}
          aria-label={t.dismiss}
          className="shrink-0 rounded-md p-1.5 text-muted transition-colors hover:bg-elevated hover:text-fg"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
