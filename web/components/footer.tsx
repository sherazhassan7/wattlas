import Link from "next/link";
import { LogoMark } from "./logo";
import { NAV_LINKS, PROVENANCE, SITE } from "@/lib/site";

export function Footer() {
  return (
    <footer className="border-t border-line bg-panel/40">
      <div className="container-wide flex flex-col gap-8 py-12 sm:flex-row sm:justify-between">
        <div className="max-w-sm">
          <div className="flex items-center gap-2.5">
            <LogoMark size={28} />
            <span className="font-display text-lg font-bold tracking-tight text-fg">
              {SITE.name}
            </span>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            {SITE.description}
          </p>
        </div>

        <nav aria-label="Footer">
          <h2 className="tabular-nums text-xs uppercase tracking-[0.2em] text-faint">
            Platform
          </h2>
          <ul className="mt-3 space-y-2">
            {NAV_LINKS.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="text-sm text-muted transition-colors hover:text-amber"
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <div className="border-t border-line/60">
        <div className="container-wide flex flex-col gap-3 py-5 text-xs text-faint">
          {/* Data provenance + how finished this is. Stated once, here. */}
          <p className="max-w-3xl leading-relaxed">{PROVENANCE}</p>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p>© {new Date().getFullYear()} Wattlas · Research & decision-support tool.</p>
            <p className="tabular-nums">
              Made for the people who plan Pakistan&apos;s grid.
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
}
