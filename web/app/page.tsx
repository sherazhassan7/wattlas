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
import { SITE, STATS } from "@/lib/site";

const CAPABILITIES = [
  {
    icon: MapIcon,
    title: "Geospatial visualization",
    body: "Every plant, substation and transmission line on an interactive map of Pakistan — layered by fuel type and voltage.",
  },
  {
    icon: Network,
    title: "Grid network model",
    body: "The high-voltage network as a graph: 66–500 kV lines, the Matiari–Lahore HVDC link, and a connected national backbone.",
  },
  {
    icon: SlidersHorizontal,
    title: "What-if scenarios",
    body: "Add a solar farm, retire a thermal plant, grow demand in a province — and see the knock-on effect on the system.",
  },
  {
    icon: LineChart,
    title: "Demand forecasting",
    body: "Machine-learning load forecasts with uncertainty bands, learned from South-Asian demand patterns and scaled to Pakistan.",
  },
  {
    icon: Layers,
    title: "Capacity planning",
    body: "Estimate transmission bottlenecks, reserve margins and the storage needed to firm up renewable generation.",
  },
  {
    icon: Cpu,
    title: "Energy transition analysis",
    body: "Evaluate renewable deployment strategies and their impact on reliability, congestion and emissions.",
  },
];

const STEPS = [
  {
    n: "01",
    title: "Map the system",
    body: "Generation assets and the transmission network are assembled from open data into one connected national model.",
  },
  {
    n: "02",
    title: "Model a scenario",
    body: "Drop new assets onto the grid or adjust demand. The platform recalculates flows, bottlenecks and balances.",
  },
  {
    n: "03",
    title: "Read the impact",
    body: "Compare before-and-after on supply, congestion, reserve margin and emissions — with every estimate clearly labelled.",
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
                <span className="block text-amber-light">electricity future.</span>
              </h1>
            </Reveal>
            <Reveal delay={0.1}>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-white/80">
                {SITE.name} is an interactive simulator for the national power
                system — visualize the grid, test what-if scenarios, and forecast
                demand. A command center for energy planning, not just a dashboard.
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
            One model of the grid. Many questions answered.
          </h2>
        </Reveal>

        <div className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
          {CAPABILITIES.map((c, i) => (
            <Reveal key={c.title} delay={(i % 3) * 0.05}>
              <article className="group h-full bg-panel p-7 transition-colors duration-200 hover:bg-elevated">
                <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-base text-amber transition-colors group-hover:border-amber/40">
                  <c.icon className="h-5 w-5" strokeWidth={1.75} />
                </div>
                <h3 className="mt-5 font-display text-lg font-semibold text-fg">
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
              From open data to decision support.
            </h2>
          </Reveal>

          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {STEPS.map((step, i) => (
              <Reveal key={step.n} delay={i * 0.08}>
                <div className="panel h-full p-7">
                  <span className="tabular-nums text-sm text-amber">{step.n}</span>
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
              Step into the control room.
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-white/75">
              Explore the live grid model and try a scenario. The simulation engine
              is actively being built — the map and tools are ready to walk through.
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
    </>
  );
}
