import Link from "next/link";
import {
  ArrowUpRight,
  Map as MapIcon,
  Network,
  LineChart,
  SlidersHorizontal,
  Layers,
  Cpu,
  CircleDot,
} from "lucide-react";
import { Reveal } from "@/components/reveal";
import { PageCaveat } from "@/components/page-caveat";
import { SITE, STATS } from "@/lib/site";

const CAPABILITIES = [
  {
    icon: MapIcon,
    title: "The grid on a map",
    body: "Every plant, substation and line on one map of Pakistan, coloured by fuel and voltage.",
  },
  {
    icon: Network,
    title: "A real network model",
    body: "The high-voltage network as a graph, from 66 kV up to 500 kV, with the Matiari-to-Lahore HVDC link and the national backbone it connects to.",
  },
  {
    icon: SlidersHorizontal,
    title: "What-if scenarios",
    body: "Add a solar farm, retire a thermal plant, or push demand up in a province, then see what it does to the rest of the system.",
  },
  {
    icon: LineChart,
    title: "Demand forecasting",
    body: "Load forecasts with uncertainty bands, learned from South-Asian demand patterns and scaled to Pakistan.",
  },
  {
    icon: Layers,
    title: "Capacity planning",
    body: "See where transmission runs tight and how much storage it takes to firm up renewables against a thinning reserve margin.",
  },
  {
    icon: Cpu,
    title: "Energy transition analysis",
    body: "Compare renewable build-out strategies and what each one does to reliability, congestion and the emissions curve.",
  },
];

const STEPS = [
  {
    n: "01",
    title: "Map the system",
    body: "We pull generation assets and the transmission network out of open data and knit them into one national model.",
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
      <section className="relative isolate overflow-hidden bg-ink">
        {/* Photographic background — save the wide pylon-sunset photo to
            web/public/hero-pylons.jpg. Falls back to the dark ink colour. */}
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-cover bg-center"
          style={{ backgroundImage: "url(/hero-pylons.jpg)" }}
        />
        {/* Legibility scrim: dark on the left/bottom, clearing toward the right */}
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10"
          style={{
            background:
              "linear-gradient(90deg, rgba(11,15,20,0.94) 0%, rgba(11,15,20,0.72) 38%, rgba(11,15,20,0.28) 72%, rgba(11,15,20,0.12) 100%), linear-gradient(0deg, rgba(11,15,20,0.6) 0%, rgba(11,15,20,0) 45%)",
          }}
        />
        <div className="container-wide py-28 lg:py-40">
          <div className="max-w-2xl">
            <Reveal>
              <span className="font-sans text-xs font-semibold uppercase tracking-[0.2em] text-amber-light">
                National grid · digital twin
              </span>
            </Reveal>
            <Reveal delay={0.05}>
              <h1 className="mt-5 font-display text-5xl font-bold leading-[1.04] tracking-tight text-white sm:text-6xl lg:text-7xl">
                Plan Pakistan&apos;s
                <span className="block text-amber-light">electricity future</span>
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
            <Reveal delay={0.2}>
              <p className="mt-6 flex items-center gap-2 text-xs text-white/60">
                <CircleDot className="h-3.5 w-3.5 text-amber-light" />
                Research preview · built on open transmission &amp; generation data
              </p>
            </Reveal>
          </div>
        </div>
      </section>

      {/* ───────────────────────── Stats band ───────────────────────── */}
      <section className="border-y border-line bg-panel/40">
        <div className="container-wide grid grid-cols-2 gap-px lg:grid-cols-4">
          {STATS.map((s, i) => (
            <Reveal key={s.label} delay={i * 0.05}>
              <div className="px-2 py-8 sm:px-6">
                <div className="flex items-baseline gap-1.5">
                  <span className="tabular-nums text-3xl font-medium text-fg sm:text-4xl">
                    {s.value}
                  </span>
                  <span className="tabular-nums text-sm text-amber">{s.unit}</span>
                </div>
                <p className="mt-2 text-sm text-muted">{s.label}</p>
                <span className="pill mt-3">{s.note}</span>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ───────────────────────── Capabilities ───────────────────────── */}
      <section className="container-wide py-20 lg:py-28">
        <Reveal>
          <span className="eyebrow">Capabilities</span>
          <h2 className="mt-3 max-w-2xl font-display text-3xl font-bold tracking-tight text-fg sm:text-4xl">
            What you can do with it
          </h2>
        </Reveal>

        <div className="mt-12 grid gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
          {CAPABILITIES.map((c, i) => (
            <Reveal key={c.title} delay={(i % 3) * 0.05}>
              <article className="group h-full rounded-xl border border-line bg-panel p-7 shadow-panel transition-transform duration-200 hover:scale-[1.03] hover:shadow-glow">
                <div className="relative mb-5 inline-flex">
                  <span
                    aria-hidden="true"
                    className="absolute -inset-3 rounded-full bg-amber/10 blur-xl"
                  />
                  <c.icon className="relative h-9 w-9 text-amber" strokeWidth={1.5} />
                </div>
                <h3 className="font-display text-lg font-semibold text-fg">
                  {c.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{c.body}</p>
              </article>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ───────────────────────── How it works ───────────────────────── */}
      <section className="border-t border-line bg-panel/30">
        <div className="container-wide py-20 lg:py-28">
          <Reveal>
            <span className="eyebrow">How it works</span>
            <h2 className="mt-3 max-w-2xl font-display text-3xl font-bold tracking-tight text-fg sm:text-4xl">
              From open data to decision support
            </h2>
          </Reveal>

          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {STEPS.map((step, i) => (
              <Reveal key={step.n} delay={i * 0.08}>
                <div className="group h-full rounded-xl border border-line bg-panel p-7 shadow-panel transition-transform duration-200 hover:scale-[1.03] hover:shadow-glow">
                  <span className="font-display text-2xl font-bold tabular-nums text-amber">
                    {step.n}
                  </span>
                  <h3 className="mt-3 font-display text-xl font-semibold text-fg">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">
                    {step.body}
                  </p>
                </div>
              </Reveal>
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
                  "linear-gradient(0deg, rgba(11,15,20,0.86) 0%, rgba(11,15,20,0.62) 100%)",
              }}
            />
            <h2 className="mx-auto max-w-2xl font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
              See it in action
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-white/75">
              Open the map, switch on the layers you care about, and run a
              scenario to see the effect on provincial supply.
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
        Everything here is built from open data and some modelling assumptions,
        so read it as planning-grade rather than a live feed. Where a number is
        estimated or forecast, we say so.
      </PageCaveat>
    </>
  );
}
