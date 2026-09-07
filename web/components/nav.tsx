"use client";

import Link from "@/components/i18n/link";
import { usePathname } from "next/navigation";
import { LangToggle } from "@/components/lang-toggle";
import { stripLocale } from "@/lib/i18n/paths";
import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Menu, X, ArrowUpRight, ReceiptText } from "lucide-react";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme-toggle";
import { NAV_LINKS } from "@/lib/site";
import type { Common } from "@/lib/i18n/dictionaries/en/common";

/* Only the nav strings, not the whole `common` slice.
   Nav is a client component, and `common.footer.rights` is a function — React
   cannot serialise a function across the server/client boundary, so passing the
   parent object throws at render. Anything crossing this line has to be plain
   data. */
type NavStrings = Common["nav"];

// Every page sits inline on the bar. At the 1560px container there is room for
// all of them, so nothing hides behind a popover. Home is omitted because the
// logo already links there.
const DESKTOP_LINKS = NAV_LINKS.filter((l) => l.href !== "/");

export function Nav({ t }: { t: NavStrings }) {
  /* Through stripLocale, always. Under the rewrite that serves English on clean
     URLs, usePathname() can report the internal `/en/bill` on the server render
     and the public `/bill` after hydration — so any comparison against a literal
     path has to be blind to which form it was handed. */
  const pathname = stripLocale(usePathname());
  const [open, setOpen] = useState(false); // mobile sheet
  const reduce = useReducedMotion();

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  // A pill that sits behind the active/hovered tab and glides between them.
  const Pill = () => (
    <motion.span
      layoutId="nav-pill"
      className="absolute inset-0 -z-10 rounded-lg bg-white/10"
      transition={
        reduce ? { duration: 0 } : { type: "spring", stiffness: 400, damping: 34 }
      }
    />
  );

  return (
    // Floating "plateau": a sleek rounded dark bar hovering over the page.
    <header className="pointer-events-none fixed inset-x-0 top-0 z-50 px-3 pb-3 pt-3 sm:px-5 sm:pb-4 sm:pt-4">
      <div className="container-wide">
        <nav
          className="pointer-events-auto relative flex h-14 items-center justify-between gap-3 rounded-xl border border-white/10 bg-ink/90 px-3 shadow-[0_14px_34px_-16px_rgba(26,24,18,0.7)] backdrop-blur-md sm:px-4"
          aria-label="Primary"
        >
          <Link
            href="/"
            className="flex items-center ps-1"
            aria-label="Wattlas home"
          >
            <Logo className="h-7 w-auto" inverted />
          </Link>

          {/* Desktop: every page inline (lg+, so mid widths use the sheet) */}
          <ul className="hidden items-center gap-0.5 lg:flex">
            {DESKTOP_LINKS.map((link) => {
              const active = isActive(link.href);
              return (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    aria-current={active ? "page" : undefined}
                    className={`relative flex items-center whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors duration-200 ${
                      active
                        ? "text-amber-light"
                        : "text-white/65 hover:text-white"
                    }`}
                  >
                    {active && <Pill />}
                    {t[link.key]}
                  </Link>
                </li>
              );
            })}
          </ul>

          {/* Right controls: language, theme, CTAs (lg), menu (below lg) */}
          <div className="flex items-center gap-1 sm:gap-2">
            {/* Kept at EVERY width, including the narrowest.
                Everything else here collapses into the hamburger below lg, but
                a reader who cannot read the current language needs the way out
                on the bar, not two taps inside a sheet they cannot navigate.
                It costs ~54px, which fits: at 360px the bar carries logo +
                toggle + theme + burger with room to spare. */}
            <LangToggle />
            <ThemeToggle />
            {/* Two CTAs, and the outlined one is deliberately the quieter of
                the pair. /bill is the page a household lands on; /explore is
                the console. Giving them both a filled accent would make the
                bar ask two questions at once and answer neither.
                Hidden below xl rather than lg: at 1024px the six inline links
                plus two buttons overflow the plateau, and the sheet below
                carries both anyway. */}
            <Link
              href="/bill"
              className="btn-nav-ghost hidden text-sm xl:inline-flex"
            >
              <ReceiptText className="h-4 w-4" />
              {t.checkMyBill}
            </Link>
            <Link
              href="/explore"
              className="btn-primary hidden text-sm lg:inline-flex"
            >
              {t.launchConsole}
              <ArrowUpRight className="rtl:-scale-x-100 h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="flex h-11 w-11 items-center justify-center rounded-lg border border-white/15 text-white lg:hidden"
              aria-expanded={open}
              aria-controls="mobile-menu"
              aria-label={open ? t.closeMenu : t.openMenu}
            >
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>

          {/* Mobile / mid sheet — the full link list, so nothing is hidden */}
          {open && (
            <div
              id="mobile-menu"
              className="absolute inset-x-0 top-[calc(100%+0.5rem)] rounded-xl border border-white/10 bg-ink/95 p-2 shadow-[0_18px_40px_-18px_rgba(26,24,18,0.8)] backdrop-blur-md lg:hidden"
            >
              <ul className="flex flex-col gap-1">
                {NAV_LINKS.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      onClick={() => setOpen(false)}
                      aria-current={isActive(link.href) ? "page" : undefined}
                      className={`block rounded-lg px-3 py-3 text-sm ${
                        isActive(link.href)
                          ? "bg-white/10 text-amber-light"
                          : "text-white/70 hover:bg-white/5 hover:text-white"
                      }`}
                    >
                      {t[link.key]}
                    </Link>
                  </li>
                ))}
                <li className="flex flex-col gap-1 px-1 pb-1 pt-1">
                  <Link
                    href="/bill"
                    onClick={() => setOpen(false)}
                    className="btn-nav-ghost w-full text-sm"
                  >
                    <ReceiptText className="h-4 w-4" />
                    Check my bill
                  </Link>
                  <Link
                    href="/explore"
                    onClick={() => setOpen(false)}
                    className="btn-primary w-full text-sm"
                  >
                    Launch console
                    <ArrowUpRight className="rtl:-scale-x-100 h-4 w-4" />
                  </Link>
                </li>
              </ul>
            </div>
          )}
        </nav>
      </div>
    </header>
  );
}
