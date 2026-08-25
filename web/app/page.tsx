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
import { BijliBabaIntro } from "@/components/bijli-baba-intro";
import { SourceNote } from "@/components/source-note";
import { HEADLINE, SITE, STATS } from "@/lib/site";

// Each capability carries its own accent colour. The icon sits in a tinted tile
// of that colour, so the section reads as colourful without boxing any text.
const CAPABILITIES = [
  {
    icon: MapIcon,
    accent: "text-cat-blue",
    tile: "bg-cat-blue/10",
    title: "The grid, on a map",
    body: "Every plant, every substation, every line. Coloured by what it burns and how much it carries.",
  },
  {
    icon: Network,
    accent: "text-cat-teal",
    tile: "bg-cat-teal/10",
    title: "Wired up properly",
    body: "The high-voltage network is a real graph here, 66 kV through 500 kV. That includes the Matiari-to-Lahore HVDC link and everything the national backbone hangs off.",
  },
  {
    icon: SlidersHorizontal,
    accent: "text-cat-violet",
    tile: "bg-cat-violet/10",
    title: "Break something and watch",
    body: "Put up a solar farm. Shut a thermal plant. Crank demand in one province. The rest of the system reacts.",
  },
  {
    icon: LineChart,
    accent: "text-cat-gold",
    tile: "bg-cat-gold/10",
    title: "Forecasts you can argue with",
    body: "Quantile forecasts with honest uncertainty bands, trained on ten years of measured Pakistani hourly demand and weather.",
  },
  {
    icon: Layers,
    accent: "text-cat-green",
    tile: "bg-cat-green/10",
    title: "Where it gets tight",
    body: "Find the transmission that runs hot, and how much storage it takes to firm up renewables when the reserve margin thins.",
  },
  {
    icon: Cpu,
    accent: "text-cat-rose",
    tile: "bg-cat-rose/10",
    title: "What the transition costs",
    body: "Try a build-out. See what it does to reliability, to congestion, and to the emissions curve.",
  },
];

const STEPS = [
  {
    n: "01",
    title: "Pull the records",
    body: "Generation assets and the transmission network come out of open data and permissioned NTDC files, then get knitted into one national model.",
  },
  {
    n: "02",
    title: "Change something",
    body: "Drop a new asset onto the grid, or move demand. The engine recomputes the provincial balances.",
  },
  {
    n: "03",
    title: "Read what happened",
    body: "Before and after, on supply and on balance. Every estimate says what kind of number it is.",
  },
];

export default function HomePage() {
  return (
    <>
      {/* ───────────────────────── Hero ───────────────────────── */}
      <section className="relative isolate -mt-20 overflow-hidden bg-ink sm:-mt-[88px]">
        {/* Photo + scrim + subtle mouse-glide parallax */}
        <HeroBackdrop />
        <div className="container-wide py-32 lg:py-48">
          {/* Wide enough that "Explore Pakistan's grid" holds one line at lg,
              instead of orphaning "grid". */}
          <div className="max-w-4xl">
            <Reveal>
              <h1 className="font-display text-5xl font-extrabold leading-[1.02] tracking-tight text-white sm:text-6xl lg:text-7xl">
                Explore Pakistan&apos;s grid
                <span className="block text-amber-light">and test what&apos;s next</span>
              </h1>
            </Reveal>
            <Reveal delay={0.1}>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-white/80">
                {SITE.name} puts the whole power system on one map. Build a
                plant. Push demand up somewhere. Watch the numbers move. It was
                made to answer the questions planners actually ask.
              </p>
            </Reveal>
            {/* The headline figure: static, inlined, on first paint. The
                comparison line gives a cold reader something to measure it by. */}
            <div className="mt-10 border-l-2 border-amber-light/70 pl-6">
              <p className="flex items-baseline gap-2">
                <span className="font-display text-6xl font-extrabold tabular-nums text-amber-light sm:text-7xl">
                  {HEADLINE.value}
                </span>
                <span className="text-2xl font-semibold text-amber-light">
                  {HEADLINE.unit}
                </span>
              </p>
              <p className="mt-2 max-w-md text-base leading-relaxed text-white/80">
                {HEADLINE.label}
              </p>
              {/* White, not amber: the photo behind is bright orange in places,
                  so the yardstick line has to stay readable wherever it lands. */}
              <p className="mt-3 max-w-lg text-lg font-semibold leading-snug text-white">
                {HEADLINE.compare}
              </p>
              <SourceNote>{HEADLINE.note}</SourceNote>
            </div>
            <Reveal delay={0.15}>
              <div className="mt-10 flex flex-wrap gap-3">
                <Link href="/explore" className="btn-launch group">
                  Launch the console
                  <span className="btn-launch-chip">
                    <ArrowUpRight className="h-5 w-5" />
                  </span>
                </Link>
                <Link href="/methodology" className="btn-launch-ghost">
                  How it works
                </Link>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* ── The four numbers ─────────────────────────────────────────── */}
      <section className="bg-gradient-to-b from-transparent via-panel/50 to-transparent">
        {/* Asymmetric on purpose. The top keeps its full breathing room under
            the hero; the bottom is halved because Bijli Baba now follows
            immediately and the two were reading as separate pages. */}
        <div className="container-wide pb-12 pt-24 lg:pb-16 lg:pt-32">
          <div className="grid gap-x-10 gap-y-16 sm:grid-cols-2 lg:grid-cols-4">
            {STATS.map((s, i) => (
              <Reveal key={s.label} delay={(i % 4) * 0.06}>
                <div>
                  <p className="flex items-baseline gap-2">
                    <span className="font-display text-5xl font-extrabold tabular-nums leading-none text-fg sm:text-6xl lg:text-7xl">
                      {s.value}
                    </span>
                    <span className="text-xl font-semibold text-amber">
                      {s.unit}
                    </span>
                  </p>
                  <p className="mt-5 text-base leading-relaxed text-muted">
                    {s.label}
                  </p>
                  <p className="mt-2 text-[10px] uppercase tracking-[0.16em] text-faint">
                    {s.note}
                  </p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ── Bijli Baba ───────────────────────────────────────────────────
          Under the four national numbers, not above them. High enough that
          somebody who came here about their own bill finds it without
          scrolling the whole page, and low enough that the hero still gets to
          make its case about the grid before we change the subject. */}
      <BijliBabaIntro />

      {/* ───────────────────────── Capabilities ───────────────────────── */}
      <section className="container-wide pb-24 pt-8 lg:pb-32 lg:pt-12">
        <Reveal>
          <h2 className="font-display text-4xl font-bold tracking-tight text-fg sm:text-5xl">
            Six things it answers
          </h2>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed text-muted">
            Some of it is what already exists. The rest is what happens if you
            change it.
          </p>
        </Reveal>

        <div className="mt-16 grid gap-x-14 gap-y-16 sm:grid-cols-2 lg:grid-cols-3">
          {CAPABILITIES.map((c, i) => (
            <Reveal key={c.title} delay={(i % 3) * 0.05}>
              <div>
                <span
                  className={`flex h-20 w-20 items-center justify-center rounded-2xl ${c.tile}`}
                >
                  <c.icon className={`h-10 w-10 ${c.accent}`} strokeWidth={1.5} />
                </span>
                <h3 className="mt-6 font-display text-2xl font-semibold text-fg">
                  {c.title}
                </h3>
                <p className="mt-3 max-w-[46ch] text-base leading-relaxed text-muted">
                  {c.body}
                </p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ───────────────────────── How it works ───────────────────────── */}
      <section className="bg-gradient-to-b from-transparent via-panel/50 to-transparent">
        <div className="container-wide py-20 lg:py-28">
          <Reveal>
            <h2 className="font-display text-4xl font-bold tracking-tight text-fg sm:text-5xl">
              From raw records to an answer
            </h2>
          </Reveal>

          <div className="mt-14 flex flex-col gap-10 md:flex-row md:items-start md:gap-6">
            {STEPS.map((step, i) => (
              <Fragment key={step.n}>
                <Reveal delay={i * 0.08} className="md:flex-1">
                  <div className="flex items-start gap-5">
                    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-amber/10 font-display text-xl font-bold text-amber">
                      {i + 1}
                    </span>
                    <div>
                      <h3 className="font-display text-xl font-semibold text-fg">
                        {step.title}
                      </h3>
                      <p className="mt-2 text-base leading-relaxed text-muted">
                        {step.body}
                      </p>
                    </div>
                  </div>
                </Reveal>
                {i < STEPS.length - 1 && (
                  <ArrowRight
                    aria-hidden="true"
                    className="hidden h-7 w-7 shrink-0 self-center text-faint md:mt-4 md:block"
                  />
                )}
              </Fragment>
            ))}
          </div>
        </div>
      </section>

      {/* ───────────────────────── CTA ───────────────────────── */}
      <section className="container-wide py-24 lg:py-32">
        <Reveal>
          <div className="relative isolate overflow-hidden rounded-2xl bg-ink p-12 text-center sm:p-20">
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
            <h2 className="mx-auto max-w-3xl font-display text-4xl font-bold tracking-tight text-white sm:text-5xl">
              Go and break the grid
            </h2>
            <p className="mx-auto mt-5 max-w-xl text-lg leading-relaxed text-white/75">
              Open the map. Turn on the layers you want. Run a scenario and
              follow it from the provinces down to individual districts.
            </p>
            <div className="mt-10 flex justify-center">
              <Link href="/explore" className="btn-launch group">
                Launch the console
                <span className="btn-launch-chip">
                  <ArrowUpRight className="h-5 w-5" />
                </span>
              </Link>
            </div>
          </div>
        </Reveal>
      </section>

      <PageCaveat>
        This is planning-grade, not a live feed. It runs on open data,
        permissioned NTDC records and a set of modelling assumptions. Estimates
        and forecasts are labelled as such wherever they appear.
      </PageCaveat>
    </>
  );
}
