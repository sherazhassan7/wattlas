import type { Metadata } from "next";
import Image from "next/image";
import { Target, Compass, ShieldCheck } from "lucide-react";
import { Reveal } from "@/components/reveal";
import { PageHeader } from "@/components/page-header";
import { PageCaveat } from "@/components/page-caveat";

export const metadata: Metadata = {
  title: "About",
  description:
    "A digital twin of Pakistan's electricity system, who it's for, and the two people building it.",
};

const PRINCIPLES = [
  {
    icon: Target,
    title: "Built to answer real questions",
    body: "The kind planners actually ask, about congestion, reserve margins and where the next plant should go. Looking good is secondary.",
  },
  {
    icon: ShieldCheck,
    title: "Honest about uncertainty",
    body: "We don't fake grid data. Whether a value is measured, derived or forecast, it's labelled so you can tell them apart.",
  },
  {
    icon: Compass,
    title: "Power-systems methods first",
    body: "We reach for graph topology, capacity factors and load shapes before generic software shortcuts.",
  },
];

const AUDIENCE = [
  "Researchers",
  "Grid planners",
  "Utilities",
  "Policymakers",
  "Investors",
];

// A two-person team — broad roles, lots of overlap.
// To add a real photo: drop the file in web/public/team/ and set `photo`,
// e.g. photo: "/team/sami.jpg". Until then a clean initials placeholder shows.
const TEAM: { name: string; role: string; photo?: string }[] = [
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
    <>
      <PageHeader
        eyebrow="About"
        title="A model of the grid you can explore"
      >
        Wattlas is a digital twin of Pakistan&apos;s generation and
        transmission system. The grid, demand and scenario tools all live in one
        place, so the people planning the country&apos;s power future can test an
        idea before anyone builds it.
      </PageHeader>

      <div className="container-wide py-16 lg:py-24">
        {/* Audience */}
        <Reveal>
          <div className="flex flex-wrap gap-2">
            {AUDIENCE.map((a) => (
              <span key={a} className="pill text-muted">
                {a}
              </span>
            ))}
          </div>
        </Reveal>

        {/* Principles */}
        <section className="mt-16">
        <div className="grid gap-4 sm:gap-5 md:grid-cols-3">
          {PRINCIPLES.map((p, i) => (
            <Reveal key={p.title} delay={i * 0.05}>
              <article className="group h-full rounded-xl border border-line bg-panel p-7 shadow-panel transition-transform duration-200 hover:scale-[1.03] hover:shadow-glow">
                <div className="relative mb-5 inline-flex">
                  <span
                    aria-hidden="true"
                    className="absolute -inset-3 rounded-full bg-amber/10 blur-xl"
                  />
                  <p.icon className="relative h-9 w-9 text-amber" strokeWidth={1.5} />
                </div>
                <h2 className="font-display text-lg font-semibold text-fg">
                  {p.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted">{p.body}</p>
              </article>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Story */}
      <section className="mx-auto mt-16 max-w-2xl">
        <Reveal>
          <h2 className="font-display text-2xl font-bold tracking-tight text-fg">
            Why we built it
          </h2>
          <div className="mt-4 space-y-4 text-muted">
            <p>
              Pakistan&apos;s power system runs on hard questions. Where should
              the next renewables go? Which corridors will congest first? How
              much storage does the grid actually need, and how fast will demand
              climb over the next decade?
            </p>
            <p>
              Answering any of them usually means stitching together scattered
              datasets and a pile of proprietary tools. We wanted one model you
              could open in a browser, with the assumptions behind each number
              in plain sight rather than buried.
            </p>
          </div>
        </Reveal>
      </section>

      {/* Team */}
      <section className="mt-20 text-center">
        <Reveal>
          <span className="eyebrow">The team</span>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-fg sm:text-4xl">
            Two people, one grid
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-muted">
            Broad roles with plenty of overlap. We trade off across the whole
            stack, from the data pipeline to the pixels.
          </p>
        </Reveal>

        <div className="mt-12 flex flex-wrap justify-center gap-x-16 gap-y-12">
          {TEAM.map((m, i) => (
            <Reveal key={m.name} delay={i * 0.08}>
              <figure className="flex w-56 flex-col items-center">
                <div className="relative h-40 w-40 overflow-hidden rounded-full border border-line bg-elevated shadow-panel sm:h-48 sm:w-48">
                  {m.photo ? (
                    <Image
                      src={m.photo}
                      alt={m.name}
                      fill
                      sizes="192px"
                      className="object-cover"
                    />
                  ) : (
                    <span className="grid h-full w-full place-items-center font-display text-4xl font-bold text-amber">
                      {initials(m.name)}
                    </span>
                  )}
                  {/* soft amber inner ring to tie into the brand */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-full"
                    style={{
                      boxShadow:
                        "inset 0 0 0 1px rgba(196,126,37,0.25), inset 0 0 30px -14px rgba(196,126,37,0.6)",
                    }}
                  />
                </div>
                <figcaption className="mt-5">
                  <p className="font-display text-xl font-semibold text-fg">
                    {m.name}
                  </p>
                  <p className="mt-1 text-sm text-muted">{m.role}</p>
                </figcaption>
              </figure>
            </Reveal>
          ))}
        </div>

        <p className="mx-auto mt-10 max-w-md text-xs leading-relaxed text-faint">
          Photo placeholders for now. Drop your images into web/public/team/ and
          set each member&apos;s photo path to swap in the real shots.
        </p>
      </section>
      </div>

      <PageCaveat>
        It&apos;s a research preview built by two people, so expect the odd rough
        edge.
      </PageCaveat>
    </>
  );
}
