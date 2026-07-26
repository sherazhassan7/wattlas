"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Menu, X, ArrowUpRight } from "lucide-react";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme-toggle";
import { NAV_LINKS } from "@/lib/site";

export function Nav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  return (
    // Floating "plateau": a sleek, rounded, dark bar that hovers on the page
    // rather than a full-width border. The transparent header reserves the gap.
    <header className="pointer-events-none sticky top-0 z-50 px-3 pb-3 pt-3 sm:px-5 sm:pb-4 sm:pt-4">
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

          {/* Desktop links */}
          <ul className="hidden items-center gap-0.5 md:flex">
            {NAV_LINKS.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  aria-current={isActive(link.href) ? "page" : undefined}
                  className={`relative whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors duration-200 ${
                    isActive(link.href)
                      ? "text-amber-light"
                      : "text-white/65 hover:text-white"
                  }`}
                >
                  {link.label}
                  {isActive(link.href) && (
                    <span className="absolute inset-x-3 -bottom-0.5 h-px bg-amber-light" />
                  )}
                </Link>
              </li>
            ))}
          </ul>

          {/* Right controls: theme toggle (always on), CTA (desktop), menu (mobile) */}
          <div className="flex items-center gap-1 sm:gap-2">
            <ThemeToggle />
            <Link
              href="/explore"
              className="btn-primary hidden text-sm md:inline-flex"
            >
              Launch console
              <ArrowUpRight className="h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="flex h-11 w-11 items-center justify-center rounded-lg border border-white/15 text-white md:hidden"
              aria-expanded={open}
              aria-controls="mobile-menu"
              aria-label={open ? "Close menu" : "Open menu"}
            >
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>

          {/* Mobile menu — drops out of the plateau as a matching dark sheet */}
          {open && (
            <div
              id="mobile-menu"
              className="absolute inset-x-0 top-[calc(100%+0.5rem)] rounded-xl border border-white/10 bg-ink/95 p-2 shadow-[0_18px_40px_-18px_rgba(26,24,18,0.8)] backdrop-blur-md md:hidden"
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
