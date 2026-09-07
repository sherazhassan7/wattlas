import type { Metadata } from "next";
import Image from "next/image";
import { Target, Compass, ShieldCheck } from "lucide-react";
import { Reveal } from "@/components/reveal";
import { PageHeader } from "@/components/page-header";
import { AudienceRotator } from "@/components/audience-rotator";
import { PylonsGraphic } from "@/components/pylons-graphic";
import Ltr from "@/components/i18n/ltr";
import { TEAM } from "@/lib/site";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/config";

export function generateMetadata({
  params,
}: {
  params: { lang: Locale };
}): Metadata {
  const { meta } = getDictionary(params.lang).about;
  return { title: meta.title, description: meta.description };
}

const PRINCIPLES = [
  { key: "questions", icon: Target, accent: "text-cat-blue", bar: "bg-cat-blue" },
  { key: "uncertainty", icon: ShieldCheck, accent: "text-cat-teal", bar: "bg-cat-teal" },
  { key: "methods", icon: Compass, accent: "text-cat-violet", bar: "bg-cat-violet" },
] as const;

const AUDIENCE = [
  "researchers",
  "planners",
  "utilities",
  "policymakers",
  "investors",
] as const;

const initials = (name: string) =>
  name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

export default function AboutPage({ params }: { params: { lang: Locale } }) {
  const t = getDictionary(params.lang).about;
  return (
    <>
      <PageHeader eyebrow={t.eyebrow} title={t.title}>
        {t.lede}
      </PageHeader>

      <div className="container-wide py-16 lg:py-24">
        {/* Audience */}
        <Reveal>
          <div className="mx-auto max-w-3xl py-6 text-center">
            <AudienceRotator
              items={AUDIENCE.map((k) => t.audience[k])}
              before={t.builtForBefore}
              after={t.builtForAfter}
              and={t.and}
              note={t.audienceNote}
            />
          </div>
        </Reveal>

        {/* Principles */}
        <section className="mt-14">
        <div className="grid gap-x-8 gap-y-10 md:grid-cols-3">
          {PRINCIPLES.map((p, i) => (
            <Reveal key={p.key} delay={i * 0.05}>
              <div>
                <span className={`block h-1 w-9 rounded-full ${p.bar}`} />
                <p.icon className={`mt-5 h-8 w-8 ${p.accent}`} strokeWidth={1.75} />
                <h2 className="mt-4 font-display text-lg font-semibold text-fg">
                  {t.principles[p.key].title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  {t.principles[p.key].body}
                </p>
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
              {t.story.heading}
            </h2>
            <div className="mt-4 space-y-4 text-muted">
              <p>{t.story.p1}</p>
              <p>{t.story.p2}</p>
            </div>
          </div>
        </Reveal>
      </section>

      {/* Team */}
      <section className="mt-20 text-center">
        <Reveal>
          <h2 className="font-display text-2xl font-bold tracking-tight text-fg sm:text-3xl">
            {t.team.heading}
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-muted">{t.team.lede}</p>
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
                <figcaption className="mt-5 text-center">
                  <p className="font-display text-xl font-semibold text-fg">
                    <Ltr>{m.name}</Ltr>
                  </p>
                  <a
                    href={`mailto:${m.email}`}
                    className="mt-1 block break-all text-sm text-muted transition-colors hover:text-amber"
                  >
                    <Ltr>{m.email}</Ltr>
                  </a>
                </figcaption>
              </figure>
            </Reveal>
          ))}
        </div>

      </section>
      </div>

    </>
  );
}
