"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  ArrowRight,
  Banknote,
  ChevronLeft,
  ChevronRight,
  Droplets,
  Factory,
  Fuel,
  MapPin,
  Moon,
  PowerOff,
  RotateCcw,
  Users,
  Zap,
  type LucideIcon,
} from "lucide-react";

/* Why the grid fails. One question for a curious non-expert: why does a
   country with more power plants than it needs still run out of power?
   Six short chapters, plain language, no boxes. Numbers come from the
   project's engine and its named reports; nothing is invented. */

/* ── motion helpers ──────────────────────────────────────────────────── */

function usePrefersReducedMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduce(mq.matches);
    const fn = (e: MediaQueryListEvent) => setReduce(e.matches);
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, []);
  return reduce;
}

function useInView<T extends Element>(
  threshold = 0.25
): [React.RefObject<T>, boolean] {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (es) => es.some((e) => e.isIntersecting) && setSeen(true),
      { threshold }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [threshold]);
  return [ref, seen];
}

function CountUp({
  to,
  className,
  decimals = 0,
}: {
  to: number;
  className?: string;
  decimals?: number;
}) {
  const reduce = usePrefersReducedMotion();
  const [ref, seen] = useInView<HTMLSpanElement>();
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!seen) return;
    if (reduce) return setV(to);
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const f = Math.min(1, (t - t0) / 900);
      setV(to * (1 - Math.pow(1 - f, 3)));
      if (f < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [seen, to, reduce]);
  return (
    <span ref={ref} className={className}>
      {v.toLocaleString(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })}
    </span>
  );
}

function Reveal({ children }: { children: ReactNode }) {
  const reduce = usePrefersReducedMotion();
  const [ref, seen] = useInView<HTMLDivElement>(0.12);
  return (
    <div
      ref={ref}
      className="transition-all duration-500"
      style={
        reduce
          ? undefined
          : {
              opacity: seen ? 1 : 0,
              transform: seen ? "none" : "translateY(14px)",
            }
      }
    >
      {children}
    </div>
  );
}

/* ── accents (one colour per chapter) ────────────────────────────────────
   Literal class strings so Tailwind keeps them. (`amber` is coral, `flow` is
   blue, `cat.*` are a sunset spread — colour doesn't follow the name.) */

type AccentKey = "amber" | "gold" | "teal" | "blue" | "violet" | "danger";

const ACCENT: Record<AccentKey, { bar: string; text: string; soft: string }> = {
  amber: { bar: "bg-amber", text: "text-amber", soft: "text-amber/70" },
  gold: { bar: "bg-cat-gold", text: "text-cat-gold", soft: "text-cat-gold/70" },
  teal: { bar: "bg-cat-teal", text: "text-cat-teal", soft: "text-cat-teal/70" },
  blue: { bar: "bg-flow", text: "text-flow", soft: "text-flow/70" },
  violet: { bar: "bg-cat-violet", text: "text-cat-violet", soft: "text-cat-violet/70" },
  danger: { bar: "bg-danger", text: "text-danger", soft: "text-danger/70" },
};

const SECTION = "mt-16 border-t border-line/60 pt-14 sm:mt-20 sm:pt-16";

function ChapterHead({
  n,
  title,
  accent,
  icon: Icon,
  children,
}: {
  n: number;
  title: string;
  accent: AccentKey;
  icon: LucideIcon;
  children?: ReactNode;
}) {
  const A = ACCENT[accent];
  return (
    <Reveal>
      <div className="flex items-center gap-2">
        <Icon className={`h-5 w-5 ${A.text}`} strokeWidth={1.75} />
        <p className={`text-xs font-bold uppercase tracking-[0.18em] ${A.text}`}>
          Chapter {n}
        </p>
      </div>
      <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-fg sm:text-4xl">
        {title}
      </h2>
      {children && (
        <div className="mt-4 max-w-[64ch] space-y-4 text-lg leading-relaxed text-muted">
          {children}
        </div>
      )}
    </Reveal>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="mt-4 text-xs leading-relaxed text-faint">{children}</p>;
}

/* ── the numbers (derived from the engine and named reports) ─────────── */

const INSTALLED = 48316;
const DEMAND = 29201;
const AVAILABLE = 27528;

/* Waterfall steps, from the engine's per-fuel availability factors applied
   to the mapped fleet. They sum exactly:
   48,316 - 1,182 - 7,227 - 8,361 - 4,018 = 27,528. */
const WATERFALL = [
  {
    title: "Start with everything",
    ded: 0,
    after: INSTALLED,
    text:
      "48,316 MW of power plants, every one in the country. The most power ever needed at once was 29,201 MW. On paper, that is plenty.",
  },
  {
    title: "The sun is down",
    ded: 1182,
    after: 47134,
    text:
      "Demand peaks at 11pm, after sunset. All the country's solar, 1,182 MW, makes nothing at that hour. This is measured, not assumed: grid solar output is 0 MW in the year's ten busiest hours.",
  },
  {
    title: "Wind and water do their own thing",
    ded: 7227,
    after: 39907,
    text:
      "Wind only counts for 22% of its 1,842 MW fleet at the evening peak. Hydro is bigger at 12,867 MW, but rivers, dams and irrigation hold it to 55%. Together that is another 7,227 MW gone.",
  },
  {
    title: "Machines age and break",
    ded: 8361,
    after: 31546,
    text:
      "Gas, coal and nuclear plants slow down in the heat, sit in repairs, or trip and fail. The model's availability (60% gas, 70% coal, 85% nuclear) removes another 8,361 MW.",
  },
  {
    title: "Too expensive to switch on",
    ded: 4018,
    after: AVAILABLE,
    text:
      "Pakistan has 7,621 MW of oil and diesel plants. Oil is the costliest fuel on the system, so these run last. Counted at 45% availability, 4,018 MW sits idle.",
  },
  {
    title: "What is actually left",
    ded: 0,
    after: AVAILABLE,
    text:
      "27,528 MW left, against 29,201 MW of demand. The country that began with nearly double its needs is now 1,673 MW short, and the power cuts begin.",
  },
];

/* T&D losses, % (measured, NEPRA SIR 2025). */
const LOSSES = [
  { disco: "SEPCO", pct: 39.2 },
  { disco: "QESCO", pct: 38.4 },
  { disco: "PESCO", pct: 37.2 },
  { disco: "HESCO", pct: 27.9 },
  { disco: "KE", pct: 14.7 },
  { disco: "MEPCO", pct: 13.8 },
  { disco: "LESCO", pct: 13.7 },
  { disco: "GEPCO", pct: 10.6 },
  { disco: "FESCO", pct: 9.0 },
  { disco: "IESCO", pct: 8.6 },
  { disco: "TESCO", pct: 8.3 },
];
const BEST_PCT = 8.6;
const FREED_GWH = 7710;
const FREED_MW = 880;

/* Measured 20-Jun-2025 (the FY25 peak day): national demand and grid solar
   output, hourly, from the NPCC series. */
const DAY_DEMAND = [28232, 28036, 27424, 26728, 26625, 25870, 24905, 24552,
  24396, 23778, 23228, 23171, 23191, 23856, 24748, 25789, 25953, 25782,
  25209, 26488, 27282, 27633, 28391, 29201];
const DAY_SOLAR = [0, 0, 0, 0, 0, 24, 109, 226, 313, 376, 408, 418, 407,
  356, 329, 273, 164, 65, 4, 0, 0, 0, 0, 0];

/* ── page ────────────────────────────────────────────────────────────── */

export function WhyGridFails() {
  return (
    <div className="pb-24">
      <Hook />
      <div className="mx-auto max-w-[1200px] px-6 sm:px-8">
        <Waterfall />
        <Money />
        <WrongPlace />
        <Leak />
        <Timing />
        <Blackouts />
        <p className="mt-16 max-w-[70ch] border-t border-line/60 pt-8 text-xs leading-relaxed text-faint">
          Figures on this page: engine outputs and availability factors from
          this project&apos;s model; measured series from NPCC; losses,
          circular debt and transformer loading from NEPRA&apos;s State of
          Industry Report 2025; loss cost from the Pakistan Electricity Review
          2025. Where a report does not give a number, this page says so
          instead of guessing one.
        </p>
      </div>
    </div>
  );
}

/* ── hero ────────────────────────────────────────────────────────────── */

function Hook() {
  return (
    <section className="relative isolate overflow-hidden bg-ink text-white">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10"
        style={{
          background:
            "radial-gradient(75% 120% at 0% -10%, rgba(249,115,22,0.18) 0%, rgba(249,115,22,0) 60%)",
        }}
      />
      <div
        aria-hidden="true"
        className="bg-contour-light pointer-events-none absolute inset-0 -z-10 opacity-[0.05]"
      />
      <div className="mx-auto max-w-[1200px] px-6 py-16 sm:px-8 lg:py-20">
        <span className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-light">
          Why the grid fails
        </span>
        <h1 className="mt-3 max-w-[18ch] font-display text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">
          Why does Pakistan still run out of power?
        </h1>
        <p className="mt-5 max-w-[52ch] text-lg leading-relaxed text-white/75">
          On paper, the country has almost twice the power plants it needs. The
          lights still go out, on bad evenings for hours. Here is where it all
          goes, in six short chapters.
        </p>
        <div className="mt-8 grid max-w-xl grid-cols-2 gap-8">
          <div>
            <p className="flex items-baseline gap-1.5">
              <CountUp
                to={INSTALLED}
                className="font-display text-4xl font-extrabold tabular-nums sm:text-5xl"
              />
              <span className="text-sm font-semibold text-amber-light">MW</span>
            </p>
            <p className="mt-1 text-sm text-white/60">power plants, installed</p>
          </div>
          <div>
            <p className="flex items-baseline gap-1.5">
              <CountUp
                to={DEMAND}
                className="font-display text-4xl font-extrabold tabular-nums sm:text-5xl"
              />
              <span className="text-sm font-semibold text-amber-light">MW</span>
            </p>
            <p className="mt-1 text-sm text-white/60">
              most power ever needed at once
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ── chapter 1: where the power goes ─────────────────────────────────── */

function Waterfall() {
  const [step, setStep] = useState(0);
  const reduce = usePrefersReducedMotion();
  const s = WATERFALL[step];
  const last = step === WATERFALL.length - 1;
  const pct = (v: number) => (v / INSTALLED) * 100;

  return (
    <section className={SECTION}>
      <ChapterHead n={1} title="Where the power goes" accent="amber" icon={Activity}>
        <p>
          Most of that power can&apos;t show up when it matters. Step through
          the busiest evening of the year, 11pm on 20 June 2025, and watch the
          usable power shrink. Every drop is the model&apos;s own arithmetic.
        </p>
      </ChapterHead>

      <div className="mt-8 max-w-[760px]">
        {/* the shrinking bar */}
        <div className="relative">
          <div className="h-14 w-full rounded-lg bg-line/25">
            <div
              className={`h-14 rounded-lg ${last ? "bg-danger/80" : "bg-amber"} ${
                reduce ? "" : "transition-all duration-700"
              }`}
              style={{ width: `${pct(s.after)}%` }}
            />
          </div>
          <div
            className="absolute top-[-6px] bottom-[-6px] w-0.5 bg-fg/70"
            style={{ left: `${pct(DEMAND)}%` }}
          />
          <span
            className="absolute top-[-22px] -translate-x-1/2 whitespace-nowrap text-[10px] font-semibold tabular-nums text-fg"
            style={{ left: `${pct(DEMAND)}%` }}
          >
            demand · 29,201 MW
          </span>
        </div>

        <div className="mt-4 flex items-baseline justify-between">
          <p className="flex items-baseline gap-1.5">
            <span
              className={`font-display text-4xl font-extrabold tabular-nums ${
                last ? "text-danger" : "text-fg"
              }`}
            >
              {s.after.toLocaleString()}
            </span>
            <span className="text-sm font-semibold text-muted">MW left</span>
          </p>
          {s.ded > 0 && (
            <span className="text-sm font-semibold tabular-nums text-danger">
              −{s.ded.toLocaleString()} MW
            </span>
          )}
          {last && (
            <span className="text-sm font-semibold tabular-nums text-danger">
              1,673 MW short
            </span>
          )}
        </div>

        <div className="mt-4 flex items-start justify-between gap-4">
          <div>
            <p className="text-base font-bold text-fg">{s.title}</p>
            <p className="mt-1.5 min-h-[6.5rem] max-w-[58ch] text-base leading-relaxed text-muted">
              {s.text}
            </p>
          </div>
          <div className="flex shrink-0 gap-1.5">
            <button
              onClick={() => setStep((v) => Math.max(0, v - 1))}
              disabled={step === 0}
              aria-label="Previous"
              className="grid h-10 w-10 place-items-center rounded-full border border-line text-muted hover:text-fg disabled:opacity-30"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            {!last ? (
              <button
                onClick={() => setStep((v) => v + 1)}
                aria-label="Next"
                className="grid h-10 w-10 place-items-center rounded-full bg-amber text-white hover:brightness-110"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                onClick={() => setStep(0)}
                aria-label="Start over"
                className="grid h-10 w-10 place-items-center rounded-full border border-line text-muted hover:text-fg"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        <div className="mt-3 flex gap-1.5">
          {WATERFALL.map((_, i) => (
            <button
              key={i}
              onClick={() => setStep(i)}
              aria-label={`Step ${i + 1}`}
              className={`h-1.5 flex-1 rounded-full transition-colors ${
                i <= step ? "bg-amber" : "bg-line"
              }`}
            />
          ))}
        </div>
        <Note>
          From the engine&apos;s per-fuel availability factors on the mapped
          fleet; the solar zero is measured (NPCC, all top-10 FY25 demand
          hours). Steps add up exactly to the model&apos;s 27,528 MW available.
        </Note>
      </div>
    </section>
  );
}

/* ── chapter 2: paid even when switched off ──────────────────────────── */

const LOOP = [
  { icon: Users, label: "People", note: "pay bills, or don't" },
  { icon: Zap, label: "DISCOs", note: "collect too little", broken: true },
  { icon: Banknote, label: "Power buyer", note: "can't pay in full" },
  { icon: Factory, label: "Generators", note: "invoices pile up" },
  { icon: Fuel, label: "Fuel suppliers", note: "want cash up front" },
] as const;

function Money() {
  const reduce = usePrefersReducedMotion();
  const [ref, seen] = useInView<HTMLDivElement>();
  return (
    <section className={SECTION}>
      <ChapterHead n={2} title="Paid even when switched off" accent="gold" icon={Banknote}>
        <p>
          Most power plants here are paid just for being available, even when
          they are switched off. These are called capacity payments, and you
          pay them in every bill. That is why the idle oil plants from Chapter 1
          still cost money.
        </p>
        <p>
          Then the money runs out. Distribution companies don&apos;t collect
          enough (Chapter 4 shows why), so they can&apos;t fully pay the power
          buyer, who can&apos;t pay the generators, who can&apos;t buy fuel, so
          plants that could run sometimes don&apos;t. The pile-up is called
          circular debt.
        </p>
      </ChapterHead>

      {/* the loop */}
      <div ref={ref} className="mt-8">
        <div className="flex flex-wrap items-stretch gap-2">
          {LOOP.map((n, i) => (
            <div key={n.label} className="flex items-center gap-2">
              <div
                className={`w-[130px] rounded-xl border px-3 py-2.5 text-center ${
                  "broken" in n && n.broken
                    ? "border-danger/50 bg-danger/[0.05]"
                    : "border-line bg-elevated"
                }`}
              >
                <n.icon
                  className={`mx-auto h-5 w-5 ${
                    "broken" in n && n.broken ? "text-danger" : "text-cat-gold"
                  }`}
                  strokeWidth={1.75}
                />
                <p className="mt-1 text-xs font-semibold text-fg">{n.label}</p>
                <p className="text-[10px] leading-tight text-faint">{n.note}</p>
              </div>
              {i < LOOP.length - 1 && (
                <ArrowRight
                  className={`h-4 w-4 shrink-0 ${
                    i === 0 ? "text-danger/70" : "text-faint"
                  } ${seen && !reduce && i === 0 ? "animate-pulse" : ""}`}
                />
              )}
            </div>
          ))}
        </div>
        <Note>
          Money should flow left to right, and power back the other way. The
          first arrow is where it breaks.
        </Note>
      </div>

      {/* the figures the reports actually give */}
      <div className="mt-8 grid max-w-[820px] gap-x-10 gap-y-6 sm:grid-cols-3">
        {[
          { v: 2393, l: "circular debt at the end of 2023-24" },
          { v: 1614, l: "at the end of 2024-25, after a big government paydown" },
          { v: 276, l: "added to the debt in one year by grid losses alone" },
        ].map((d) => (
          <div key={d.l}>
            <p className="flex items-baseline gap-1.5">
              <span className="font-display text-3xl font-extrabold tabular-nums text-cat-gold sm:text-4xl">
                Rs <CountUp to={d.v} />
              </span>
              <span className="text-sm font-semibold text-cat-gold/70">bn</span>
            </p>
            <p className="mt-1.5 max-w-[26ch] text-sm leading-snug text-muted">
              {d.l}
            </p>
          </div>
        ))}
      </div>
      <Note>
        Debt figures: NEPRA State of Industry Report 2025. Loss contribution:
        Pakistan Electricity Review 2025, p.19. The reports don&apos;t give one
        clean figure for yearly capacity payments, so this page doesn&apos;t
        quote one.
      </Note>
    </section>
  );
}

/* ── chapter 3: the power is in the wrong place ──────────────────────── */

function WrongPlace() {
  const [mode, setMode] = useState<"plants" | "people">("plants");
  const [geo, setGeo] = useState<{
    outline: string;
    plants: { x: number; y: number; r: number }[];
    demand: { x: number; y: number; r: number }[];
  } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const W = 560;
    const H = 520;
    const LON = [60.5, 78.0];
    const LAT = [23.4, 37.2];
    const px = (lon: number) => ((lon - LON[0]) / (LON[1] - LON[0])) * W;
    const py = (lat: number) => (1 - (lat - LAT[0]) / (LAT[1] - LAT[0])) * H;
    Promise.all([
      fetch("/data/provinces.geojson").then((r) => r.json()),
      fetch("/data/grid.json").then((r) => r.json()),
      fetch("/data/district_demand.json").then((r) => r.json()),
      fetch("/data/pk_districts_simplified.geojson").then((r) => r.json()),
    ])
      .then(([prov, grid, dd, dists]) => {
        let outline = "";
        for (const f of prov.features) {
          const polys =
            f.geometry.type === "Polygon"
              ? [f.geometry.coordinates]
              : f.geometry.coordinates;
          for (const poly of polys) {
            for (const ring of poly) {
              outline +=
                ring
                  .filter((_: unknown, i: number) => i % 3 === 0)
                  .map(
                    (c: number[], i: number) =>
                      `${i ? "L" : "M"}${px(c[0]).toFixed(1)},${py(
                        c[1]
                      ).toFixed(1)}`
                  )
                  .join("") + "Z";
            }
          }
        }
        const plants = (grid.plants as any[])
          .filter((p) => p.capacity_mw > 0 && p.lat)
          .map((p) => ({
            x: px(p.lon),
            y: py(p.lat),
            r: 1.5 + Math.sqrt(p.capacity_mw) / 8,
          }));
        const centroid = (f: any): [number, number] | null => {
          const g = f.geometry;
          if (!g) return null;
          const ring =
            g.type === "Polygon"
              ? g.coordinates?.[0]
              : g.type === "MultiPolygon"
              ? g.coordinates?.[0]?.[0]
              : null;
          if (!ring?.length) return null;
          let sx = 0;
          let sy = 0;
          for (const c of ring) {
            sx += c[0];
            sy += c[1];
          }
          return [sx / ring.length, sy / ring.length];
        };
        const demand: { x: number; y: number; r: number }[] = [];
        for (const f of dists.features) {
          const row = dd.districts[f.properties.adm2_pcode];
          if (!row || row.mw[0] <= 0) continue;
          const c = centroid(f);
          if (!c) continue;
          demand.push({
            x: px(c[0]),
            y: py(c[1]),
            r: 1.5 + Math.sqrt(row.mw[0]) / 6,
          });
        }
        setGeo({ outline, plants, demand });
      })
      .catch(() => setFailed(true));
  }, []);

  return (
    <section className={SECTION}>
      <ChapterHead
        n={3}
        title="The power is in the wrong place"
        accent="teal"
        icon={MapPin}
      >
        <p>
          Much of the power is made in the south: Thar coal, Karachi&apos;s
          plants, the wind corridor. But most of the people, and most of the
          demand, are up north in Punjab. Switch between the two maps and you
          can see the gap.
        </p>
      </ChapterHead>

      <div className="mt-8">
        <div className="flex gap-1.5">
          {(
            [
              ["plants", "Where the power is made"],
              ["people", "Where it is used"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setMode(id)}
              aria-pressed={mode === id}
              className={`rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${
                mode === id
                  ? "border-cat-teal/50 bg-cat-teal/10 text-cat-teal"
                  : "border-line text-muted hover:text-fg"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {geo ? (
          // The map sits on its own panel — on the bare page background the
          // outline and dots wash out against the base colour and contour texture.
          <figure className="panel mt-4 w-full max-w-[760px] p-4 sm:p-6">
            <svg viewBox="0 0 560 520" className="max-h-[460px] w-full">
              <path
                d={geo.outline}
                stroke="currentColor"
                className="fill-elevated text-faint"
                strokeWidth={1.2}
              />
              {(mode === "plants" ? geo.plants : geo.demand).map((p, i) => (
                <circle
                  key={i}
                  cx={p.x}
                  cy={p.y}
                  r={p.r}
                  className={mode === "plants" ? "fill-amber" : "fill-flow"}
                  fillOpacity={0.65}
                  stroke="currentColor"
                  strokeOpacity={0.45}
                  strokeWidth={0.5}
                />
              ))}
            </svg>
            <figcaption className="mt-3 border-t border-line/60 pt-3 text-xs text-muted">
              {mode === "plants"
                ? "231 plants, sized by capacity (measured)"
                : "District demand, sized by station peaks (measured + modelled)"}
            </figcaption>
          </figure>
        ) : failed ? (
          <p className="py-16 text-sm text-muted">
            The map couldn&apos;t load. The rest of the chapter still stands.
          </p>
        ) : (
          <p className="py-16 text-sm text-muted">Loading map…</p>
        )}
      </div>

      <Reveal>
        <div className="mt-8 max-w-[680px] border-l-2 border-cat-teal/50 bg-cat-teal/[0.05] py-5 pl-5">
          <p className="text-lg font-bold text-fg">But the wires aren&apos;t the problem</p>
          <p className="mt-2 max-w-[60ch] text-base leading-relaxed text-muted">
            You&apos;d expect the long haul from south to north to be the
            bottleneck. It isn&apos;t, at least not in the evening. This project
            measured the lines between provinces against the power that needs to
            move, and the busiest one runs at just 24.7% of what it can carry.
            The rest are lower. At the peak, the problem isn&apos;t moving the
            power. It&apos;s that there isn&apos;t enough power to move.
          </p>
          <Note>
            Model finding: required transfers (zonal balance) vs measured PSS/E
            line limits, FY25 evening peak.
          </Note>
        </div>
      </Reveal>
    </section>
  );
}

/* ── chapter 4: power no one pays for ────────────────────────────────── */

function Leak() {
  const [whatIf, setWhatIf] = useState(false);
  const reduce = usePrefersReducedMotion();
  const [ref, seen] = useInView<HTMLDivElement>();
  const maxPct = LOSSES[0].pct;
  return (
    <section className={SECTION}>
      <ChapterHead n={4} title="Power no one pays for" accent="blue" icon={Droplets}>
        <p>
          Between the power station and a paying customer, electricity leaks
          away: old wires, theft, and bills that never get collected. How much
          depends a lot on where you live. These are the measured loss rates for
          every distribution company.
        </p>
      </ChapterHead>

      <div ref={ref} className="mt-8 max-w-[720px]">
        <div className="space-y-2">
          {LOSSES.map((d) => {
            const capped = whatIf && d.pct > 20;
            const val = capped ? BEST_PCT : d.pct;
            return (
              <div key={d.disco} className="flex items-center gap-3">
                <span className="w-16 shrink-0 text-xs font-semibold tabular-nums text-fg">
                  {d.disco}
                </span>
                <div className="h-4 flex-1 rounded-full bg-line/25">
                  <div
                    className={`h-4 rounded-full ${
                      capped ? "bg-ok/70" : d.pct > 20 ? "bg-danger/80" : "bg-flow/80"
                    } ${reduce ? "" : "transition-all duration-700"}`}
                    style={{ width: seen ? `${(val / maxPct) * 100}%` : "0%" }}
                  />
                </div>
                <span className="w-12 shrink-0 text-right text-xs tabular-nums text-muted">
                  {val.toFixed(1)}%
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-4">
          <button
            onClick={() => setWhatIf((v) => !v)}
            aria-pressed={whatIf}
            className={`rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${
              whatIf
                ? "border-ok/50 bg-ok/10 text-ok"
                : "border-flow/50 bg-flow/10 text-flow hover:bg-flow/20"
            }`}
          >
            {whatIf ? "Back to reality" : "What if the worst four matched the best?"}
          </button>
          {whatIf && (
            <p className="text-sm tabular-nums">
              <span className="font-display text-xl font-extrabold text-ok">
                ~{FREED_GWH.toLocaleString()} GWh
              </span>{" "}
              <span className="text-muted">
                freed a year, about {FREED_MW} MW around the clock
              </span>
            </p>
          )}
        </div>
        <Note>
          Losses measured (NEPRA SIR 2025). The what-if uses those rates and
          each company&apos;s reported sales: bringing SEPCO, QESCO, PESCO and
          HESCO down to IESCO&apos;s 8.6% saves the energy shown, roughly half
          the evening gap, without building anything.
        </Note>
      </div>
    </section>
  );
}

/* ── chapter 5: the problem is at night ──────────────────────────────── */

function Timing() {
  const reduce = usePrefersReducedMotion();
  const [ref, seen] = useInView<SVGSVGElement>();
  const [f, setF] = useState(0);
  useEffect(() => {
    if (!seen) return;
    if (reduce) return setF(1);
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 1800);
      setF(p);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [seen, reduce]);

  const W = 640;
  const H = 220;
  const PADL = 46;
  const PADB = 22;
  const x = (h: number) => PADL + (h / 23) * (W - PADL - 10);
  const yD = (v: number) => 12 + (1 - v / 30000) * (H - 12 - PADB);
  const n = Math.max(2, Math.ceil(f * 24));
  const demandPath = DAY_DEMAND.slice(0, n)
    .map((v, h) => `${h ? "L" : "M"}${x(h).toFixed(1)},${yD(v).toFixed(1)}`)
    .join("");
  const solarPath =
    `M${x(0).toFixed(1)},${yD(0).toFixed(1)}` +
    DAY_SOLAR.slice(0, n)
      .map((v, h) => `L${x(h).toFixed(1)},${yD(v).toFixed(1)}`)
      .join("") +
    `L${x(n - 1).toFixed(1)},${yD(0).toFixed(1)}Z`;

  return (
    <section className={SECTION}>
      <ChapterHead n={5} title="The problem is at night" accent="violet" icon={Moon}>
        <p>
          Rooftop solar now quietly covers the daytime, so the hours the grid
          strains hardest have slid into the evening. 47 of the year&apos;s 50
          busiest hours fall between 7pm and 1am. Here is the peak day itself:
          national demand on top, and underneath, to the same scale, everything
          the grid&apos;s solar made.
        </p>
      </ChapterHead>

      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="mt-8 w-full max-w-[760px]">
        {[0, 10000, 20000, 29201].map((v) => (
          <g key={v}>
            <line
              x1={PADL}
              x2={W - 10}
              y1={yD(v)}
              y2={yD(v)}
              stroke="currentColor"
              className="text-line"
              strokeOpacity={0.4}
              strokeWidth={0.6}
            />
            <text
              x={PADL - 6}
              y={yD(v) + 3}
              textAnchor="end"
              fontSize={9}
              className="fill-current text-faint"
            >
              {(v / 1000).toFixed(0)}k
            </text>
          </g>
        ))}
        <path d={solarPath} fill="#E8A13C" fillOpacity={0.55} />
        <path
          d={demandPath}
          fill="none"
          stroke="#B23A2E"
          strokeWidth={2}
          strokeLinejoin="round"
        />
        {[0, 6, 12, 18, 23].map((h) => (
          <text
            key={h}
            x={x(h)}
            y={H - 6}
            textAnchor="middle"
            fontSize={9}
            className="fill-current text-faint"
          >
            {String(h).padStart(2, "0")}:00
          </text>
        ))}
        {f >= 1 && (
          <>
            <text
              x={x(23) - 4}
              y={yD(29201) - 8}
              textAnchor="end"
              fontSize={10}
              fontWeight={700}
              fill="#B23A2E"
            >
              demand peaks · 29,201 MW
            </text>
            <text x={x(11)} y={yD(418) - 8} textAnchor="middle" fontSize={10} fill="#B45309">
              grid solar, only 418 MW at most
            </text>
          </>
        )}
      </svg>
      <Note>
        Measured: NPCC hourly demand and grid-solar output, 20 June 2025 (the
        FY25 peak day). Rooftop solar is invisible to the grid operator and
        shows up here only as lower daytime demand.
      </Note>

      <Reveal>
        <div className="mt-8 flex max-w-[820px] flex-wrap items-center justify-between gap-4 border-l-2 border-cat-violet/50 bg-cat-violet/[0.05] py-5 pl-5 pr-5">
          <p className="max-w-[52ch] text-base leading-relaxed text-muted">
            So adding more solar does nothing for the evening shortfall, because
            the shortfall starts after sunset. Only storage or firm power moves
            it. Don&apos;t take this page&apos;s word for it.
          </p>
          <Link
            href="/explore?view=forecast"
            className="flex shrink-0 items-center gap-1.5 rounded-full bg-cat-violet px-4 py-2 text-sm font-semibold text-white hover:brightness-110"
          >
            Try it in the simulator
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </Reveal>
    </section>
  );
}

/* ── chapter 6: when the whole grid fails ────────────────────────────── */

function Blackouts() {
  const reduce = usePrefersReducedMotion();
  const [ref, seen] = useInView<HTMLDivElement>();
  return (
    <section className={SECTION}>
      <ChapterHead n={6} title="When the whole grid fails" accent="danger" icon={PowerOff}>
        <p>
          The nationwide blackouts of January 2021 and January 2023 were a
          different problem from the evening squeeze. They happened in winter,
          at low demand, when the grid had plenty of power but lost its balance:
          the system split apart and shut itself down within minutes. A
          different failure, with a different fix, and outside what this
          project&apos;s model covers.
        </p>
        <p>
          The 2023 blackout shows the imbalance best. Breaking took about four
          minutes. Putting the country back together took more than twenty
          hours.
        </p>
      </ChapterHead>

      <div ref={ref} className="mt-8 max-w-[720px] space-y-4">
        <div>
          <div className="flex items-baseline justify-between text-sm">
            <span className="text-fg">Losing the grid</span>
            <span className="font-semibold tabular-nums text-danger">
              ~4 minutes
            </span>
          </div>
          <div className="mt-1.5 h-4 rounded-full bg-line/25">
            <div
              className={`h-4 rounded-full bg-danger ${
                reduce ? "" : "transition-all duration-700"
              }`}
              style={{ width: seen ? "0.4%" : "0%", minWidth: 6 }}
            />
          </div>
        </div>
        <div>
          <div className="flex items-baseline justify-between text-sm">
            <span className="text-fg">Getting it back</span>
            <span className="font-semibold tabular-nums text-fg">20+ hours</span>
          </div>
          <div className="mt-1.5 h-4 rounded-full bg-line/25">
            <div
              className={`h-4 rounded-full bg-amber ${
                reduce ? "" : "transition-all duration-1000"
              }`}
              style={{ width: seen ? "100%" : "0%" }}
            />
          </div>
        </div>
        <Note>
          Both bars to the same time scale. Source: NEPRA inquiry report, 23
          January 2023.
        </Note>
      </div>
    </section>
  );
}
