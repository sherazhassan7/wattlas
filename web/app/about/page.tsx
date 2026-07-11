import type { Metadata } from "next";
import Image from "next/image";
import { Target, Compass, ShieldCheck } from "lucide-react";
import { Reveal } from "@/components/reveal";
import { PageHeader } from "@/components/page-header";
import { PageCaveat } from "@/components/page-caveat";
import { AudienceRotator } from "@/components/audience-rotator";
import { PylonsGraphic } from "@/components/pylons-graphic";

export const metadata: Metadata = {
  title: "About",
  description:
    "A digital twin of Pakistan's electricity system, who it's for, and the two people building it.",
};

const PRINCIPLES = [
  {
    icon: Target,
    accent: "text-cat-blue",
    bar: "bg-cat-blue",
    title: "Built to answer real questions",
    body: "The kind planners actually ask, about congestion, reserve margins and where the next plant should go. Looking good is secondary.",
  },
  {
    icon: ShieldCheck,
    accent: "text-cat-teal",
    bar: "bg-cat-teal",
    title: "Honest about uncertainty",
    body: "We don't fake grid data. Whether a value is measured, derived or forecast, it's labelled so you can tell them apart.",
  },
  {
    icon: Compass,
    accent: "text-cat-violet",
    bar: "bg-cat-violet",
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
          <div className="mx-auto max-w-3xl py-6 text-center">
            <AudienceRotator items={AUDIENCE} />
          </div>
        </Reveal>

        {/* Principles */}
        <section className="mt-14">
        <div className="grid gap-x-8 gap-y-10 md:grid-cols-3">
          {PRINCIPLES.map((p, i) => (
            <Reveal key={p.title} delay={i * 0.05}>
              <div>
                <span className={`block h-1 w-9 rounded-full ${p.bar}`} />
                <p.icon className={`mt-5 h-8 w-8 ${p.accent}`} strokeWidth={1.75} />
                <h2 className="mt-4 font-display text-lg font-semibold text-fg">
                  {p.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted">{p.body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Story */}
      <section className="mt-16 grid items-center gap-10 md:grid-cols-2 lg:gap-16">
        <Reveal>
          <PylonsGraphic className="mx-auto w-full max-w-md md:mx-0" />
        </Reveal>
        <Reveal delay={0.08}>
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-fg sm:text-3xl">
              Why we built it
            </h2>
            <div className="mt-4 space-y-4 text-muted">
              <p>
                Pakistan&apos;s power system runs on hard questions. Where should
                the next renewables go? Which corridors will congest first? How
                much storage does the grid actually need, and how fast will
                demand climb over the next decade?
              </p>
              <p>
                Answering any of them usually means stitching together scattered
                datasets and a pile of proprietary tools. We wanted one model
                you could open in a browser, with the assumptions behind each
                number in plain sight rather than buried.
              </p>
            </div>
          </div>
        </Reveal>
      </section>

      {/* Team */}
      <section className="mt-20 text-center">
        <Reveal>
          <h2 className="font-display text-2xl font-bold tracking-tight text-fg sm:text-3xl">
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
                        "inset 0 0 0 1px rgba(194,65,12,0.25), inset 0 0 30px -14px rgba(194,65,12,0.6)",
                    }}
                  />
                </div>
                <figcaption className="mt-5">
                  <p className="font-display text-xl font-semibold text-fg">
                    {m.name}
                  </p>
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
