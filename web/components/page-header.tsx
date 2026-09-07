import { Reveal } from "@/components/reveal";

/**
 * Dark "command-strip" page header — the darker counterpart to the landing
 * hero. Gives every inner page a grounded dark element while sharing the
 * contour-atlas texture and amber accents that run through the site.
 */
export function PageHeader({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <section className="relative isolate overflow-hidden bg-ink">
      {/* warm amber bloom from the top-left */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10"
        style={{
          background:
            "radial-gradient(75% 120% at 0% -10%, rgb(var(--bloom-a) / 0.18) 0%, rgb(var(--bloom-a) / 0) 60%)",
        }}
      />
      {/* faint white contour lines (atlas identity) */}
      <div
        aria-hidden="true"
        className="bg-contour-light pointer-events-none absolute inset-0 -z-10 opacity-[0.05]"
      />
      <div className="container-wide py-14 lg:py-20">
        <Reveal>
          <span className="font-sans text-xs font-semibold uppercase tracking-[0.2em] text-amber-light">
            {eyebrow}
          </span>
          <h1 className="mt-3 max-w-3xl font-display text-4xl font-bold leading-[1.06] tracking-tight text-white sm:text-5xl">
            {title}
          </h1>
          {children && (
            <div className="page-lede mt-5 max-w-2xl text-lg leading-relaxed text-white/75">
              {children}
            </div>
          )}
        </Reveal>
      </div>
    </section>
  );
}
