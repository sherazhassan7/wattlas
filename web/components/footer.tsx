import Link from "@/components/i18n/link";
import { LogoMark } from "./logo";
import { NAV_LINKS, PROVENANCE, SITE } from "@/lib/site";
import type { Common } from "@/lib/i18n/dictionaries/en/common";

export function Footer({ t }: { t: Common }) {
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
            {t.footer.description}
          </p>
        </div>

        <nav aria-label="Footer">
          <h2 className="tabular-nums text-xs uppercase tracking-[0.2em] text-faint">
            {t.footer.heading}
          </h2>
          <ul className="mt-3 space-y-2">
            {NAV_LINKS.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="text-sm text-muted transition-colors hover:text-amber"
                >
                  {t.nav[link.key]}
                </Link>
              </li>
            ))}
            {/* Listed here rather than added to NAV_LINKS.
                That array also drives the nav bar, which already carries /bill
                as a button - so putting it in the array would show it twice up
                there, and push six inline links plus two buttons past the width
                of the plateau at 1024px. The footer is the one place it was
                genuinely missing. */}
            <li>
              <Link
                href="/bill"
                className="text-sm text-muted transition-colors hover:text-amber"
              >
                {t.footer.billAssistant}
              </Link>
            </li>
          </ul>
        </nav>
      </div>

      <div className="border-t border-line/60">
        <div className="container-wide flex flex-col gap-3 py-5 text-xs text-faint">
          {/* Data provenance + how finished this is. Stated once, here. */}
          <p className="max-w-3xl leading-relaxed">{t.footer.provenance}</p>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p>{t.footer.rights({ year: new Date().getFullYear() })}</p>
            <p className="tabular-nums">
              {t.footer.madeFor}
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
}
