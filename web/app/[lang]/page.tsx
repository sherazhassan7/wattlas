import { Fragment } from "react";
import Link from "@/components/i18n/link";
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
import BijliBaba from "@/components/bijli-baba";
import Ltr from "@/components/i18n/ltr";
import { Reveal } from "@/components/reveal";
import { PageCaveat } from "@/components/page-caveat";
import { HeroBackdrop } from "@/components/hero-backdrop";
import { BijliBabaIntro } from "@/components/bijli-baba-intro";
import { SourceNote } from "@/components/source-note";
import { HEADLINE, SITE, STATS } from "@/lib/site";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/config";

// Each capability carries its own accent colour. The icon sits in a tinted tile
// of that colour, so the section reads as colourful without boxing any text.
/* Icon and colour only. The words live in the dictionary, keyed by `key`, so
   the six cards are written once per language rather than once per language per
   component. */
const CAPABILITIES = [
  { key: "map", icon: MapIcon, accent: "text-cat-blue", tile: "bg-cat-blue/10" },
  { key: "network", icon: Network, accent: "text-cat-teal", tile: "bg-cat-teal/10" },
  { key: "scenarios", icon: SlidersHorizontal, accent: "text-cat-violet", tile: "bg-cat-violet/10" },
  { key: "forecasts", icon: LineChart, accent: "text-cat-gold", tile: "bg-cat-gold/10" },
  { key: "tight", icon: Layers, accent: "text-cat-green", tile: "bg-cat-green/10" },
  { key: "transition", icon: Cpu, accent: "text-cat-rose", tile: "bg-cat-rose/10" },
] as const;

const STEPS = [
  { key: "pull" },
  { key: "change" },
  { key: "read" },
] as const;

export default function HomePage({ params }: { params: { lang: Locale } }) {
  const d = getDictionary(params.lang).home;
  return (
    <>
      {/* ───────────────────────── Hero ───────────────────────── */}
      <section className="relative isolate -mt-20 overflow-hidden bg-ink sm:-mt-[88px]">
        {/* Photo + scrim + subtle mouse-glide parallax */}
        <HeroBackdrop />
        <div className="container-wide py-32 lg:py-48">
          {/* The headline names BOTH products. It used to read "Explore
              Pakistan's grid / and test what's next", which is an accurate
              description of half the site — and the half a household arriving
              with a bill in their hand has no use for. They were bouncing. */}
          <div className="max-w-4xl">
            <Reveal>
              <h1 className="font-display text-5xl font-extrabold leading-[1.02] tracking-tight text-white sm:text-6xl lg:text-7xl">
                {d.hero.titleTop}
                <span className="block text-amber-light">{d.hero.titleBottom}</span>
              </h1>
            </Reveal>
            <Reveal delay={0.1}>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-white/80">
                {d.hero.lede}
              </p>
            </Reveal>
            {/* The headline figure: static, inlined, on first paint. The
                comparison line gives a cold reader something to measure it by. */}
            <div className="mt-10 border-s-2 border-amber-light/70 ps-6">
              {/* Figure and unit are ONE isolate, but an INLINE one.
                  Both parts must sit in the same LTR run or bidi renders
                  "1,673 MW" as "MW 1,673" — and the isolate has to stay inline,
                  because wrapping the block in it drags the whole figure to the
                  left edge of a right-aligned page. */}
              <p className="flex items-baseline">
                <Ltr className="inline-flex items-baseline gap-2">
                  <span className="font-display text-6xl font-extrabold tabular-nums text-amber-light sm:text-7xl">
                    {HEADLINE.value}
                  </span>
                  <span className="text-2xl font-semibold text-amber-light">
                    {HEADLINE.unit}
                  </span>
                </Ltr>
              </p>
              <p className="mt-2 max-w-md text-base leading-relaxed text-white/80">
                {d.headline.label}
              </p>
              {/* White, not amber: the photo behind is bright orange in places,
                  so the yardstick line has to stay readable wherever it lands. */}
              <p className="mt-3 max-w-lg text-lg font-semibold leading-snug text-white">
                {d.headline.compare}
              </p>
              <SourceNote>{d.headline.note}</SourceNote>
            </div>
            <Reveal delay={0.15}>
              <div className="mt-10 flex flex-wrap gap-3">
                <Link href="/explore" className="btn-launch group">
                  {d.hero.launchConsole}
                  <span className="btn-launch-chip">
                    <ArrowUpRight className="rtl:-scale-x-100 h-5 w-5" />
                  </span>
                </Link>
                {/* The second CTA is now the other product, not the docs. A
                    reader who wants "how it works" has the Methodology link in
                    the nav; a reader holding a bill had nothing. */}
                <Link href="/bill" className="btn-launch-ghost">
                  {d.hero.checkMyBill}
                </Link>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* ── The two doors ─────────────────────────────────────────────────
          Directly under the hero, because "what is this site" has to be
          answered before anything else competes for attention. Two cards of
          deliberately equal weight — same size, same treatment, neither one
          styled as the primary — so that whichever half you arrived for, one of
          them is obviously yours. Each names its reader before it names its
          features, because the first question is "is this for me". */}
      <section className="container-wide pt-16 lg:pt-24">
        <div className="grid gap-4 md:grid-cols-2">
          <Reveal>
            <Link
              href="/explore"
              className="group flex h-full flex-col rounded-2xl border border-line bg-panel p-8 transition-colors hover:border-amber/60"
            >
              <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-cat-blue/10">
                <MapIcon className="h-7 w-7 text-cat-blue" strokeWidth={1.5} />
              </span>
              <p className="mt-6 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
                {d.doors.grid.audience}
              </p>
              <h2 className="mt-2 font-display text-2xl font-bold text-fg">
                {d.doors.grid.title}
              </h2>
              <p className="mt-3 flex-1 text-base leading-relaxed text-muted">
                {d.doors.grid.body}
              </p>
              <span className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-amber">
                {d.doors.grid.cta}
                <ArrowRight className="rtl:-scale-x-100 h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          </Reveal>

          <Reveal delay={0.06}>
            <Link
              href="/bill"
              className="group flex h-full flex-col rounded-2xl border border-line bg-panel p-8 transition-colors hover:border-amber/60"
            >
              {/* His actual face, at the size the character sheet gives a
                  profile. An icon here would say "feature"; he says "someone". */}
              <BijliBaba mood="rest" size={56} />
              <p className="mt-6 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
                {d.doors.bill.audience}
              </p>
              <h2 className="mt-2 font-display text-2xl font-bold text-fg">
                {d.doors.bill.title}
              </h2>
              <p className="mt-3 flex-1 text-base leading-relaxed text-muted">
                {d.doors.bill.body}
              </p>
              <span className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-amber">
                {d.doors.bill.cta}
                <ArrowRight className="rtl:-scale-x-100 h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          </Reveal>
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
              <Reveal key={s.labelKey} delay={(i % 4) * 0.06}>
                <div>
                  <p className="flex items-baseline">
                    <Ltr className="inline-flex items-baseline gap-2">
                      <span className="font-display text-5xl font-extrabold tabular-nums leading-none text-fg sm:text-6xl lg:text-7xl">
                        {s.value}
                      </span>
                      <span className="text-xl font-semibold text-amber">
                        {s.unitKey ? d.stats[s.unitKey] : s.unit}
                      </span>
                    </Ltr>
                  </p>
                  <p className="mt-5 text-base leading-relaxed text-muted">
                    {d.stats[s.labelKey]}
                  </p>
                  <p className="mt-2 text-[10px] uppercase tracking-[0.16em] text-faint">
                    {d.stats[s.noteKey]}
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
      <BijliBabaIntro t={d.baba} />

      {/* ───────────────────────── Capabilities ───────────────────────── */}
      <section className="container-wide pb-24 pt-8 lg:pb-32 lg:pt-12">
        <Reveal>
          <h2 className="font-display text-4xl font-bold tracking-tight text-fg sm:text-5xl">
            {d.capabilities.title}
          </h2>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed text-muted">
            {/* Named as the console's six, not the site's six. These have
                nothing to do with the bill assistant, and a reader who has just
                met both halves needs to know which one this list belongs to. */}
            {d.capabilities.lede}
          </p>
        </Reveal>

        <div className="mt-16 grid gap-x-14 gap-y-16 sm:grid-cols-2 lg:grid-cols-3">
          {CAPABILITIES.map((c, i) => (
            <Reveal key={c.key} delay={(i % 3) * 0.05}>
              <div>
                <span
                  className={`flex h-20 w-20 items-center justify-center rounded-2xl ${c.tile}`}
                >
                  <c.icon className={`h-10 w-10 ${c.accent}`} strokeWidth={1.5} />
                </span>
                <h3 className="mt-6 font-display text-2xl font-semibold text-fg">
                  {d.capabilities[c.key].title}
                </h3>
                <p className="mt-3 max-w-[46ch] text-base leading-relaxed text-muted">
                  {d.capabilities[c.key].body}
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
              {d.steps.title}
            </h2>
          </Reveal>

          <div className="mt-14 flex flex-col gap-10 md:flex-row md:items-start md:gap-6">
            {STEPS.map((step, i) => (
              <Fragment key={step.key}>
                <Reveal delay={i * 0.08} className="md:flex-1">
                  <div className="flex items-start gap-5">
                    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-amber/10 font-display text-xl font-bold text-amber">
                      {i + 1}
                    </span>
                    <div>
                      <h3 className="font-display text-xl font-semibold text-fg">
                        {d.steps[step.key].title}
                      </h3>
                      <p className="mt-2 text-base leading-relaxed text-muted">
                        {d.steps[step.key].body}
                      </p>
                    </div>
                  </div>
                </Reveal>
                {i < STEPS.length - 1 && (
                  <ArrowRight
                    aria-hidden="true"
                    className="rtl:-scale-x-100 hidden h-7 w-7 shrink-0 self-center text-faint md:mt-4 md:block"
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
              {d.cta.title}
            </h2>
            <p className="mx-auto mt-5 max-w-xl text-lg leading-relaxed text-white/75">
              {d.cta.body}
            </p>
            <div className="mt-10 flex justify-center">
              <Link href="/explore" className="btn-launch group">
                {d.cta.button}
                <span className="btn-launch-chip">
                  <ArrowUpRight className="rtl:-scale-x-100 h-5 w-5" />
                </span>
              </Link>
            </div>
          </div>
        </Reveal>
      </section>

      <PageCaveat>
        {d.caveat}
      </PageCaveat>
    </>
  );
}
