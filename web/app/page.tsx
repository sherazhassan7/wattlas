import { Fragment } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  ArrowRight,
  Map as MapIcon,
  Network,
  LineChart,
  SlidersHorizontal,
  Layers,
  Cpu,
} from "lucide-react";
import { Reveal } from "@/components/reveal";
import { PageCaveat } from "@/components/page-caveat";
import { HeroBackdrop } from "@/components/hero-backdrop";
import { HEADLINE, SITE, STATS } from "@/lib/site";

// Each capability carries its own accent colour (icon + short rule) so the
// section reads as colourful without boxing anything.
const CAPABILITIES = [
  {
    icon: MapIcon,
    accent: "text-cat-blue",
    bar: "bg-cat-blue",
    title: "The grid on a map",
    body: "Every plant, substation and line on one map of Pakistan, coloured by fuel and voltage.",
  },
  {
    icon: Network,
    accent: "text-cat-teal",
    bar: "bg-cat-teal",
    title: "A real network model",
    body: "The high-voltage network as a graph, from 66 kV up to 500 kV, with the Matiari-to-Lahore HVDC link and the national backbone it connects to.",
  },
  {
    icon: SlidersHorizontal,
    accent: "text-cat-violet",
    bar: "bg-cat-violet",
    title: "What-if scenarios",
    body: "Add a solar farm or a battery, retire a thermal plant, or push demand up, then see what it does to the rest of the system.",
  },
  {
    icon: LineChart,
    accent: "text-cat-gold",
    bar: "bg-cat-gold",
    title: "Demand forecasting",
    body: "Quantile forecasts with calibrated uncertainty bands, trained on ten years of measured Pakistani hourly demand and weather.",
  },
  {
    icon: Layers,
    accent: "text-cat-green",
    bar: "bg-cat-green",
    title: "Capacity planning",
    body: "See where transmission runs tight and how much storage it takes to firm up renewables against a thinning reserve margin.",
  },
  {
    icon: Cpu,
    accent: "text-cat-rose",
    bar: "bg-cat-rose",
    title: "Energy transition analysis",
    body: "Compare renewable build-out strategies and what each one does to reliability, congestion and the emissions curve.",
  },
];

const STEPS = [
  {
    n: "01",
    title: "Map the system",
    body: "We pull generation assets and the transmission network out of open data and permissioned NTDC records, and knit them into one national model.",
  },
  {
    n: "02",
    title: "Model a scenario",
    body: "Drop new assets onto the grid or change demand, and the engine recomputes the provincial balances.",
  },
  {
    n: "03",
    title: "Read the impact",
    body: "Look at the before and after on supply and balance, with every estimate labelled for what it is.",
  },
];

export default function HomePage() {
  return (
    <>
      {/* ───────────────────────── Hero ───────────────────────── */}
      <section className="relative isolate -mt-20 overflow-hidden bg-ink sm:-mt-[88px]">
        {/* Photo + scrim + subtle mouse-glide parallax */}
        <HeroBackdrop />
        <div className="container-wide py-28 lg:py-40">
          <div className="max-w-2xl">
            <Reveal>
              <h1 className="font-display text-5xl font-extrabold leading-[1.02] tracking-tight text-white sm:text-6xl lg:text-7xl">
                Explore Pakistan&apos;s grid
                <span className="block text-amber-light">and test what&apos;s next</span>
              </h1>
            </Reveal>
            <Reveal delay={0.1}>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-white/80">
                {SITE.name} puts Pakistan&apos;s power grid on one map. Add a
                plant, push demand up in a province, and watch how the numbers
                move. It&apos;s a planning tool, built to answer real questions
                about the system.
              </p>
            </Reveal>
            {/* The headline figure: static, inlined, on first paint. */}
            <div className="mt-8 border-l-2 border-amber-light/70 pl-5">
              <p className="flex items-baseline gap-2">
                <span className="font-display text-5xl font-extrabold tabular-nums text-amber-light sm:text-6xl">
                  {HEADLINE.value}
                </span>
                <span className="text-xl font-semibold text-amber-light">
                  {HEADLINE.unit}
                </span>
                <span className="text-lg text-white/85">{HEADLINE.label}</span>
              </p>
              <p className="mt-1 text-xs text-white/55">{HEADLINE.note}</p>
            </div>
            <Reveal delay={0.15}>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/explore" className="btn-primary">
                  Launch the console
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/methodology"
                  className="btn border border-white/25 bg-white/5 text-white backdrop-blur-sm hover:border-amber-light/70 hover:text-amber-light"
                >
                  How it works
                </Link>
              </div>
            </Reveal>
          </div>
        </div>

        {/* Badge pinned to the bottom-left edge of the photo */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0">
          <div className="container-wide pb-6">
            <p className="flex items-center gap-2 text-xs text-white/60">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-light" />
              Research preview · built from open data plus permissioned NTDC
              records of Pakistan&apos;s plants and power lines
            </p>
          </div>
        </div>
      </section>

      {/* ───────────────────────── Stats band (static, no rotation) ── */}
      <section className="border-y border-line bg-panel/40">
        <div className="container-wide py-16 lg:py-20">
          <div className="grid grid-cols-2 gap-8 text-center lg:grid-cols-4">
            {STATS.map((s) => (
              <div key={s.label} className="flex flex-col items-center">
                <div className="flex items-baseline gap-1.5">
                  <span className="tabular-nums text-4xl font-medium text-fg">
                    {s.value}
                  </span>
                  <span className="tabular-nums text-sm text-amber">
                    {s.unit}
                  </span>
                </div>
                <p className="mt-2 text-sm text-muted">{s.label}</p>
                <span className="pill mt-3">{s.note}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ───────────────────────── Capabilities ───────────────────────── */}
      <section className="container-wide py-20 lg:py-28">
        <Reveal>
          <h2 className="font-display text-2xl font-bold tracking-tight text-fg sm:text-3xl">
            Capabilities
          </h2>
        </Reveal>

        <div className="mt-10 grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
          {CAPABILITIES.map((c, i) => (
            <Reveal key={c.title} delay={(i % 3) * 0.05}>
              <div className="group">
                <span className={`block h-1 w-9 rounded-full ${c.bar}`} />
                <c.icon className={`mt-5 h-8 w-8 ${c.accent}`} strokeWidth={1.75} />
                <h3 className="mt-4 font-display text-lg font-semibold text-fg">
                  {c.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{c.body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ───────────────────────── How it works ───────────────────────── */}
      <section className="border-y border-line bg-panel/40">
        <div className="container-wide py-20 lg:py-28">
          <Reveal>
            <h2 className="font-display text-2xl font-bold tracking-tight text-fg sm:text-3xl">
              How it works
            </h2>
          </Reveal>

          <div className="mt-12 flex flex-col gap-8 md:flex-row md:items-start md:gap-4">
            {STEPS.map((step, i) => (
              <Fragment key={step.n}>
                <Reveal delay={i * 0.08} className="md:flex-1">
                  <div className="flex items-start gap-4">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber/10 font-display text-lg font-bold text-amber">
                      {i + 1}
                    </span>
                    <div>
                      <h3 className="font-display text-lg font-semibold text-fg">
                        {step.title}
                      </h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-muted">
                        {step.body}
                      </p>
                    </div>
                  </div>
                </Reveal>
                {i < STEPS.length - 1 && (
                  <ArrowRight
                    aria-hidden="true"
                    className="hidden h-6 w-6 shrink-0 self-center text-faint md:mt-3 md:block"
                  />
                )}
              </Fragment>
            ))}
          </div>
        </div>
      </section>

      {/* ───────────────────────── CTA ───────────────────────── */}
      <section className="container-wide py-20 lg:py-28">
        <Reveal>
          <div className="relative isolate overflow-hidden rounded-2xl border border-line bg-ink p-10 text-center sm:p-16">
            {/* Aerial night-city image — save to web/public/grid-night.jpg.
                Falls back to the dark ink colour if absent. */}
            <div
              aria-hidden="true"
              className="absolute inset-0 -z-10 bg-cover bg-center"
              style={{ backgroundImage: "url(/grid-night.jpg)" }}
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 -z-10"
              style={{
                background:
                  "linear-gradient(0deg, rgba(23,17,15,0.86) 0%, rgba(23,17,15,0.62) 100%)",
              }}
            />
            <h2 className="mx-auto max-w-2xl font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
              See it in action
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-white/75">
              Open the map, switch on the layers you care about, and run a
              scenario to see the effect from provinces down to districts.
            </p>
            <div className="mt-8 flex justify-center">
              <Link href="/explore" className="btn-primary">
                Launch the console
                <ArrowUpRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </Reveal>
      </section>

      <PageCaveat>
        Everything here is built from open data, permissioned NTDC records and
        some modelling assumptions, so read it as planning-grade rather than a
        live feed. Where a number is estimated or forecast, we say so.
      </PageCaveat>
    </>
  );
}
