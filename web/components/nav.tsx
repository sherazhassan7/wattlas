"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Menu, X, ArrowUpRight, ChevronDown } from "lucide-react";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme-toggle";
import { NAV_LINKS } from "@/lib/site";

// The bar is split so it never crowds: three "core" experiences sit inline,
// the quieter pages tuck behind a "More" popover. The full list still lives in
// NAV_LINKS (footer + mobile sheet use it), so nothing becomes unreachable.
const CORE = [
  { href: "/explore", label: "Explore" },
  { href: "/failures", label: "Grid Failures" },
  { href: "/facts", label: "Fun Facts" },
];
const MORE = [
  { href: "/methodology", label: "Methodology" },
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
];

export function Nav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false); // mobile sheet
  const [moreOpen, setMoreOpen] = useState(false); // desktop "More" popover
  const reduce = useReducedMotion();
  const moreRef = useRef<HTMLLIElement>(null);

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);
  const moreActive = MORE.some((l) => isActive(l.href));

  // Close the "More" popover on outside click or Escape.
  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node))
        setMoreOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMoreOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [moreOpen]);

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
            className="flex items-center pl-1"
            aria-label="Wattlas home"
          >
            <Logo className="h-7 w-auto" inverted />
          </Link>

          {/* Desktop: core pills + More (lg+, so mid widths use the sheet) */}
          <ul className="hidden items-center gap-1 lg:flex">
            {CORE.map((link) => {
              const active = isActive(link.href);
              return (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    aria-current={active ? "page" : undefined}
                    className={`relative flex items-center rounded-lg px-3 py-2 text-sm transition-colors duration-200 ${
                      active
                        ? "text-amber-light"
                        : "text-white/65 hover:text-white"
                    }`}
                  >
                    {active && <Pill />}
                    {link.label}
                  </Link>
                </li>
              );
            })}

            {/* More popover */}
            <li className="relative" ref={moreRef}>
              <button
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                aria-expanded={moreOpen}
                aria-haspopup="menu"
                className={`relative flex items-center gap-1 rounded-lg px-3 py-2 text-sm transition-colors duration-200 ${
                  moreActive || moreOpen
                    ? "text-amber-light"
                    : "text-white/65 hover:text-white"
                }`}
              >
                {moreActive && <Pill />}
                More
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform duration-200 ${
                    moreOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
              {moreOpen && (
                <motion.div
                  role="menu"
                  initial={reduce ? false : { opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16 }}
                  className="absolute right-0 top-[calc(100%+0.6rem)] w-52 rounded-xl border border-white/10 bg-ink/95 p-1.5 shadow-[0_18px_40px_-18px_rgba(26,24,18,0.8)] backdrop-blur-md"
                >
                  {MORE.map((link) => (
                    <Link
                      key={link.href}
                      href={link.href}
                      role="menuitem"
                      onClick={() => setMoreOpen(false)}
                      aria-current={isActive(link.href) ? "page" : undefined}
                      className={`block rounded-lg px-3 py-2 text-sm transition-colors ${
                        isActive(link.href)
                          ? "bg-white/10 text-amber-light"
                          : "text-white/70 hover:bg-white/5 hover:text-white"
                      }`}
                    >
                      {link.label}
                    </Link>
                  ))}
                </motion.div>
              )}
            </li>
          </ul>

          {/* Right controls: theme toggle, CTA (lg), menu (below lg) */}
          <div className="flex items-center gap-1 sm:gap-2">
            <ThemeToggle />
            <Link
              href="/explore"
              className="btn-primary hidden text-sm lg:inline-flex"
            >
              Launch console
              <ArrowUpRight className="h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="flex h-11 w-11 items-center justify-center rounded-lg border border-white/15 text-white lg:hidden"
              aria-expanded={open}
              aria-controls="mobile-menu"
              aria-label={open ? "Close menu" : "Open menu"}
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
                      {link.label}
                    </Link>
                  </li>
                ))}
                <li className="px-1 pb-1 pt-1">
                  <Link
                    href="/explore"
                    onClick={() => setOpen(false)}
                    className="btn-primary w-full text-sm"
                  >
                    Launch console
                    <ArrowUpRight className="h-4 w-4" />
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
