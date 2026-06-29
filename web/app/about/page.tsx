import type { Metadata } from "next";
import { Target, Compass, ShieldCheck, Users } from "lucide-react";
import { Reveal } from "@/components/reveal";

export const metadata: Metadata = {
  title: "About",
  description:
    "Wattlas is a national-scale digital twin of Pakistan's electricity system — who it's for and the principles behind it.",
};

const PRINCIPLES = [
  {
    icon: Target,
    title: "Decision-grade, not decorative",
    body: "Wattlas is built to answer real planning questions — congestion, reserve margins, storage needs — not just to look good.",
  },
  {
    icon: ShieldCheck,
    title: "Honest about uncertainty",
    body: "We never fabricate grid data. Measured, derived, synthetic and forecast values are always distinguished and labelled.",
  },
  {
    icon: Compass,
    title: "Domain-first methods",
    body: "Power-systems and network-science methods come before generic software shortcuts — graph topology, capacity factors, load shapes.",
  },
];

const AUDIENCE = [
  "Researchers",
  "Grid planners",
  "Utilities",
  "Policymakers",
  "Investors",
];

// Placeholder team — to be replaced with the real team once finalized.
// A two-person team — broad roles, lots of overlap.
const TEAM = [
  { name: "Sami Shahid", role: "Front-end, product & design" },
  { name: "Sheraz", role: "Back-end, data & modelling" },
];

const initials = (name: string) =>
  name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

export default function AboutPage() {
  return (
    <div className="container-wide py-16 lg:py-24">
      {/* Mission */}
      <Reveal>
        <span className="eyebrow">About</span>
        <h1 className="mt-3 max-w-3xl font-display text-4xl font-bold tracking-tight text-fg sm:text-5xl">
          A command center for the energy transition.
        </h1>
        <p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted">
          Wattlas is an interactive digital twin of Pakistan&apos;s electricity
          generation and transmission system. It brings the grid, demand and
          scenario simulation into one place — so the people planning the
          country&apos;s power future can test ideas before they are built.
        </p>
      </Reveal>

      {/* Audience */}
      <Reveal delay={0.05}>
        <div className="mt-8 flex flex-wrap gap-2">
          {AUDIENCE.map((a) => (
            <span key={a} className="pill text-muted">
              {a}
            </span>
          ))}
        </div>
      </Reveal>

      {/* Principles */}
      <section className="mt-16">
        <div className="grid gap-px overflow-hidden rounded-2xl border border-line bg-line md:grid-cols-3">
          {PRINCIPLES.map((p, i) => (
            <Reveal key={p.title} delay={i * 0.05}>
              <article className="h-full bg-panel p-7">
                <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-base text-amber">
                  <p.icon className="h-5 w-5" strokeWidth={1.75} />
                </div>
                <h2 className="mt-5 font-display text-lg font-semibold text-fg">
                  {p.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted">{p.body}</p>
              </article>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Story */}
      <section className="mt-16 grid gap-10 lg:grid-cols-[1fr_1fr]">
        <Reveal>
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-fg">
              Why we built it
            </h2>
            <div className="mt-4 space-y-4 text-muted">
              <p>
                Pakistan&apos;s power system faces hard questions: where to add
                renewables, which corridors will congest, how much storage is
                needed, and how demand will grow over the next decade.
              </p>
              <p>
                Answering them usually means stitching together scattered datasets
                and proprietary tools. Wattlas pulls the grid into a single,
                explorable model — and makes the assumptions behind every number
                visible instead of hidden.
              </p>
            </div>
          </div>
        </Reveal>
        <Reveal delay={0.05}>
          <div className="panel p-7">
            <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-fg">
              <Users className="h-5 w-5 text-amber" strokeWidth={1.75} />
              The team
            </h2>
            <p className="mt-1.5 text-sm text-muted">
              Two people — we help each other across the stack.
            </p>
            <ul className="mt-5 space-y-3">
              {TEAM.map((m, i) => (
                <li key={i} className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full border border-line bg-elevated text-xs font-semibold text-amber">
                    {initials(m.name)}
                  </span>
                  <div>
                    <p className="text-sm font-medium text-fg">{m.name}</p>
                    <p className="text-xs text-muted">{m.role}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </Reveal>
      </section>
    </div>
  );
}
