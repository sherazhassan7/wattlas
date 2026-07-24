"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Banknote,
  ChevronLeft,
  ChevronRight,
  Factory,
  Fuel,
  RotateCcw,
  Users,
  Zap,
} from "lucide-react";

/* Why the grid fails. One question for a smart non-expert: why does a
   country with more power plants than it needs still run out of
   electricity? Six chapters, each with an interactive or a visual.
   Numbers come from the project's engine and its sourced documents
   (NEPRA SIR 2025, PER 2025, NPCC series); nothing is invented. */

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

function useInView<T extends HTMLElement>(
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

function Reveal({ children }: { children: React.ReactNode }) {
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

const CHAPTER =
  "text-[11px] font-semibold uppercase tracking-[0.14em] text-amber";
const H2 =
  "mt-1.5 font-display text-xl font-bold tracking-tight text-fg sm:text-[22px]";
const PROSE = "mt-2.5 max-w-[64ch] text-sm leading-relaxed text-muted sm:text-[15px]";

/* ── the numbers (derived from the engine and sourced docs) ──────────── */

const INSTALLED = 48316;
const DEMAND = 29201;
const AVAILABLE = 27528;

/* Waterfall steps, derived from the engine's per-fuel availability
   factors applied to the mapped fleet. They sum exactly:
   48,316 - 1,182 - 7,227 - 8,361 - 4,018 = 27,528. */
const WATERFALL = [
  {
    title: "Start with everything",
    ded: 0,
    after: INSTALLED,
    text:
      "48,316 MW of generating capacity, every plant in the country as mapped in this project. The highest demand ever recorded is 29,201 MW. On paper, comfortable.",
  },
  {
    title: "The sun is down",
    ded: 1182,
    after: 47134,
    text:
      "Demand peaks at 23:00, four hours after sunset. The grid's entire solar fleet, 1,182 MW of it, contributes exactly nothing at that hour. This is measured, not assumed: grid solar output is 0 MW in all of the year's top ten demand hours.",
  },
  {
    title: "Wind and water do what they do",
    ded: 7227,
    after: 39907,
    text:
      "Wind blows when it blows: the model counts 22% of the 1,842 MW fleet at the evening peak. Hydro is bigger, 12,867 MW, but reservoirs, irrigation schedules and seasonal flows hold it to 55%. Together another 7,227 MW is not there.",
  },
  {
    title: "Machines age, machines break",
    ded: 8361,
    after: 31546,
    text:
      "Gas, coal and nuclear plants get derated in the heat, sit in maintenance, or trip on forced outages. The model's availability factors (60% gas, 70% coal, 85% nuclear) take away another 8,361 MW.",
  },
  {
    title: "Too expensive to switch on",
    ded: 4018,
    after: AVAILABLE,
    text:
      "Pakistan has 7,621 MW of furnace-oil and diesel plants. Furnace oil is the costliest fuel on the system, so these run last, when everything else is exhausted. Counted at 45% availability, 4,018 MW of paper capacity sits idle.",
  },
  {
    title: "What is actually there",
    ded: 0,
    after: AVAILABLE,
    text:
      "27,528 MW available, against 29,201 MW of demand. The country that started this page with nearly double its needs is now 1,673 MW short, and somewhere the feeders start dropping.",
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
/* What-if, computed from SIR losses and PER sales volumes:
   bringing SEPCO/QESCO/PESCO/HESCO to IESCO's 8.6% frees ~7,710 GWh a
   year, an average of ~880 MW around the clock. */
const FREED_GWH = 7710;
const FREED_MW = 880;

/* Measured 20-Jun-2025 (the FY25 peak day): national demand and grid
   solar output, hourly, from the NPCC series. */
const DAY_DEMAND = [28232, 28036, 27424, 26728, 26625, 25870, 24905, 24552,
  24396, 23778, 23228, 23171, 23191, 23856, 24748, 25789, 25953, 25782,
  25209, 26488, 27282, 27633, 28391, 29201];
const DAY_SOLAR = [0, 0, 0, 0, 0, 24, 109, 226, 313, 376, 408, 418, 407,
  356, 329, 273, 164, 65, 4, 0, 0, 0, 0, 0];

/* ── page ────────────────────────────────────────────────────────────── */

export function WhyGridFails() {
  return (
    <div className="px-4 py-12 sm:px-6">
      <div className="mx-auto max-w-[880px] pb-16">
        <Hook />
        <Waterfall />
        <Money />
        <WrongPlace />
        <Leak />
        <Timing />
        <Blackouts />
      </div>
    </div>
  );
}

/* ── the hook ────────────────────────────────────────────────────────── */

function Hook() {
  return (
    <header>
      <p className={CHAPTER}>Why the grid fails</p>
      <h1 className="mt-2 font-display text-3xl font-extrabold leading-tight tracking-tight text-fg sm:text-4xl">
        Twice the power plants.
        <br />
        Still not enough power.
      </h1>
      <div className="mt-6 grid max-w-xl grid-cols-2 gap-6">
        <div>
          <p className="flex items-baseline gap-1.5">
            <CountUp
              to={INSTALLED}
              className="font-display text-4xl font-extrabold tabular-nums text-fg sm:text-5xl"
            />
            <span className="text-sm font-semibold text-amber">MW</span>
          </p>
          <p className="mt-1 text-xs text-muted">of power plants, installed</p>
        </div>
        <div>
          <p className="flex items-baseline gap-1.5">
            <CountUp
              to={DEMAND}
              className="font-display text-4xl font-extrabold tabular-nums text-fg sm:text-5xl"
            />
            <span className="text-sm font-semibold text-amber">MW</span>
          </p>
          <p className="mt-1 text-xs text-muted">
            highest demand ever recorded
          </p>
        </div>
      </div>
      <p className="mt-6 max-w-[62ch] text-base leading-relaxed text-muted">
        On paper, Pakistan has almost twice the generating capacity it
        needs. The lights still go out, on the worst evenings for hours at
        a time. Here is where it goes.
      </p>
    </header>
  );
}

/* ── chapter 1: the vanishing capacity ───────────────────────────────── */

function Waterfall() {
  const [step, setStep] = useState(0);
  const reduce = usePrefersReducedMotion();
  const s = WATERFALL[step];
  const last = step === WATERFALL.length - 1;
  const pct = (v: number) => (v / INSTALLED) * 100;

  return (
    <section className="mt-16">
      <Reveal>
        <p className={CHAPTER}>Chapter 1 · The vanishing capacity</p>
        <h2 className={H2}>Watch 20,788 MW disappear</h2>
        <p className={PROSE}>
          Follow the fleet from the nameplate total to what can actually
          show up on the worst evening of the year, 23:00 on 20 June 2025.
          Every deduction is the model&apos;s own availability arithmetic.
        </p>
      </Reveal>

      <div className="mt-6 rounded-2xl border border-line bg-panel p-5">
        {/* the shrinking bar */}
        <div className="relative">
          <div className="h-12 w-full rounded-lg bg-line/25">
            {/* remaining capacity */}
            <div
              className={`h-12 rounded-lg ${
                last ? "bg-danger/80" : "bg-amber"
              } ${reduce ? "" : "transition-all duration-700"}`}
              style={{ width: `${pct(s.after)}%` }}
            />
          </div>
          {/* demand marker */}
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
        <div className="mt-3 flex items-baseline justify-between">
          <p className="flex items-baseline gap-1.5">
            <span
              className={`font-display text-3xl font-extrabold tabular-nums ${
                last ? "text-danger" : "text-fg"
              }`}
            >
              {s.after.toLocaleString()}
            </span>
            <span className="text-sm font-semibold text-muted">MW left</span>
          </p>
          {s.ded > 0 && (
            <span className="tabular-nums text-sm font-semibold text-danger">
              −{s.ded.toLocaleString()} MW
            </span>
          )}
          {last && (
            <span className="tabular-nums text-sm font-semibold text-danger">
              1,673 MW short
            </span>
          )}
        </div>

        <div className="mt-3 flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-fg">{s.title}</p>
            <p className="mt-1 min-h-[6.5rem] max-w-[58ch] text-sm leading-relaxed text-muted">
              {s.text}
            </p>
          </div>
          <div className="flex shrink-0 gap-1.5">
            <button
              onClick={() => setStep((v) => Math.max(0, v - 1))}
              disabled={step === 0}
              aria-label="Previous"
              className="grid h-9 w-9 place-items-center rounded-full border border-line text-muted hover:text-fg disabled:opacity-30"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            {!last ? (
              <button
                onClick={() => setStep((v) => v + 1)}
                aria-label="Next deduction"
                className="grid h-9 w-9 place-items-center rounded-full border border-amber/50 bg-amber/10 text-amber hover:bg-amber/20"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                onClick={() => setStep(0)}
                aria-label="Start over"
                className="grid h-9 w-9 place-items-center rounded-full border border-line text-muted hover:text-fg"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
        <div className="mt-2 flex gap-1.5">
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
        <p className="mt-3 text-[11px] text-faint">
          Derived from the engine&apos;s per-fuel availability factors
          applied to the mapped fleet; solar zero is measured (NPCC, all
          top-10 FY25 demand hours). Steps sum exactly to the model&apos;s
          27,528 MW available.
        </p>
      </div>
    </section>
  );
}

/* ── chapter 2: the money problem ────────────────────────────────────── */

const LOOP = [
  { icon: Users, label: "Consumers", note: "pay bills, or don't" },
  { icon: Zap, label: "DISCOs", note: "collect too little", broken: true },
  { icon: Banknote, label: "Power purchaser", note: "can't pay in full" },
  { icon: Factory, label: "Generators", note: "invoices pile up" },
  { icon: Fuel, label: "Fuel suppliers", note: "want cash up front" },
] as const;

function Money() {
  const reduce = usePrefersReducedMotion();
  const [ref, seen] = useInView<HTMLDivElement>();
  return (
    <section className="mt-16">
      <Reveal>
        <p className={CHAPTER}>Chapter 2 · The money problem</p>
        <h2 className={H2}>Plants that never run still get paid</h2>
        <p className={PROSE}>
          Most of Pakistan&apos;s power plants were contracted on
          take-or-pay terms: the buyer pays for the plant&apos;s
          availability whether or not its electricity is used. These are
          called capacity payments, and they are why idle furnace-oil
          plants from Chapter 1 are a cost even while switched off.
          Consumers carry that cost in every bill.
        </p>
        <p className={PROSE}>
          Then the loop breaks. Distribution companies do not collect
          enough (Chapter 4 shows why), so they cannot pay the central
          power purchaser in full, so it cannot pay generators, so
          generators cannot buy fuel, so plants that could run sometimes
          do not. The industry calls the accumulated shortfall circular
          debt.
        </p>
      </Reveal>

      {/* the loop, animated */}
      <div ref={ref} className="mt-6 rounded-2xl border border-line bg-panel p-5">
        <div className="flex flex-wrap items-stretch justify-center gap-2">
          {LOOP.map((n, i) => (
            <div key={n.label} className="flex items-center gap-2">
              <div
                className={`w-[120px] rounded-xl border px-3 py-2.5 text-center ${
                  "broken" in n && n.broken
                    ? "border-danger/50 bg-danger/[0.05]"
                    : "border-line bg-elevated"
                }`}
              >
                <n.icon
                  className={`mx-auto h-5 w-5 ${
                    "broken" in n && n.broken ? "text-danger" : "text-amber"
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
        <p className="mt-3 text-center text-[11px] text-faint">
          Money is supposed to flow left to right and electricity back the
          other way. The first arrow is where it breaks.
        </p>
      </div>

      {/* the figures the sources actually state */}
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-line bg-panel p-4">
          <p className="flex items-baseline gap-1">
            <span className="font-display text-2xl font-extrabold tabular-nums text-fg">
              Rs <CountUp to={2393} />
            </span>
            <span className="text-xs font-semibold text-amber">billion</span>
          </p>
          <p className="mt-1 text-xs leading-snug text-muted">
            circular debt at end FY2023-24
          </p>
        </div>
        <div className="rounded-xl border border-line bg-panel p-4">
          <p className="flex items-baseline gap-1">
            <span className="font-display text-2xl font-extrabold tabular-nums text-fg">
              Rs <CountUp to={1614} />
            </span>
            <span className="text-xs font-semibold text-amber">billion</span>
          </p>
          <p className="mt-1 text-xs leading-snug text-muted">
            at end FY2024-25, after a large government paydown
          </p>
        </div>
        <div className="rounded-xl border border-line bg-panel p-4">
          <p className="flex items-baseline gap-1">
            <span className="font-display text-2xl font-extrabold tabular-nums text-fg">
              Rs <CountUp to={276} />
            </span>
            <span className="text-xs font-semibold text-amber">billion</span>
          </p>
          <p className="mt-1 text-xs leading-snug text-muted">
            added to the debt in FY24 by grid losses alone
          </p>
        </div>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-faint">
        Debt figures: NEPRA State of Industry Report 2025 circular-debt
        table. Loss contribution: Pakistan Electricity Review 2025, p.19.
        The source documents in this project do not state one clean
        rupee figure for annual capacity payments, so this page does not
        quote one.
      </p>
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
    // simple equirectangular projection into the SVG box
    const LON = [60.5, 77.6];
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
        // district demand dots at rough polygon centroids. A few
        // districts in the simplified file carry empty
        // GeometryCollection geometries (simplification artifacts);
        // return null for those and skip rather than throwing.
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
    <section className="mt-16">
      <Reveal>
        <p className={CHAPTER}>Chapter 3 · The wrong place</p>
        <h2 className={H2}>The plants are south. The people are north.</h2>
        <p className={PROSE}>
          Thar coal, Karachi&apos;s fleet, the wind corridor: much of the
          generation sits in the south. Lahore, Faisalabad, Gujranwala and
          the rest of the Punjab load belt sit a thousand kilometres
          north. Flip between the two and the mismatch is the map.
        </p>
      </Reveal>

      <div className="mt-5 rounded-2xl border border-line bg-panel p-4">
        <div className="flex justify-center gap-1.5">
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
              className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                mode === id
                  ? "border-amber/50 bg-amber/10 text-amber"
                  : "border-line text-muted hover:text-fg"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {geo ? (
          <svg viewBox="0 0 560 520" className="mx-auto mt-3 max-h-[420px] w-full">
            <path
              d={geo.outline}
              fill="none"
              stroke="currentColor"
              className="text-line"
              strokeWidth={1}
            />
            {(mode === "plants" ? geo.plants : geo.demand).map((p, i) => (
              <circle
                key={i}
                cx={p.x}
                cy={p.y}
                r={p.r}
                fill={mode === "plants" ? "#E8A13C" : "#4A7AA5"}
                fillOpacity={0.55}
                stroke={mode === "plants" ? "#B45309" : "#2E4E6B"}
                strokeOpacity={0.5}
                strokeWidth={0.5}
              />
            ))}
            <text x={12} y={506} fontSize={10} className="fill-current text-faint">
              {mode === "plants"
                ? "231 plants, sized by capacity (measured)"
                : "district demand, sized by station peaks (measured + modelled)"}
            </text>
          </svg>
        ) : failed ? (
          <p className="py-16 text-center text-xs text-muted">
            Map data couldn&apos;t load. The rest of the chapter stands
            without it.
          </p>
        ) : (
          <p className="py-16 text-center text-xs text-muted">Loading map…</p>
        )}
      </div>

      <Reveal>
        <div className="mt-4 rounded-2xl border border-amber/40 bg-amber/[0.05] p-5">
          <p className="text-sm font-semibold text-fg">
            Now the twist: the wires are fine.
          </p>
          <p className="mt-1.5 max-w-[62ch] text-sm leading-relaxed text-muted">
            You might expect the long haul from south to north to be the
            bottleneck. It is not, at least not at the evening peak. This
            project measured the inter-provincial corridors against the
            transfers the balance requires, and the busiest one runs at
            24.7% of its rated capacity. The rest run lower. At peak, the
            problem is not moving the power. It is that there is not
            enough power to move.
          </p>
          <p className="mt-2 text-[11px] text-faint">
            Model finding: required transfers (zonal balance) vs measured
            PSS/E cut-set capacities, FY25 evening peak.
          </p>
        </div>
      </Reveal>
    </section>
  );
}

/* ── chapter 4: the leak ─────────────────────────────────────────────── */

function Leak() {
  const [whatIf, setWhatIf] = useState(false);
  const reduce = usePrefersReducedMotion();
  const [ref, seen] = useInView<HTMLDivElement>();
  const maxPct = LOSSES[0].pct;
  return (
    <section className="mt-16">
      <Reveal>
        <p className={CHAPTER}>Chapter 4 · The leak</p>
        <h2 className={H2}>Generated, delivered, never paid for</h2>
        <p className={PROSE}>
          Between the power station and a paying customer, electricity
          leaks away: technical losses in old wires, theft, and bills that
          never get collected. How much depends enormously on where you
          are. These are the measured loss rates for every distribution
          company.
        </p>
      </Reveal>

      <div ref={ref} className="mt-5 rounded-2xl border border-line bg-panel p-5">
        <div className="space-y-1.5">
          {LOSSES.map((d) => {
            const capped = whatIf && d.pct > 20;
            const val = capped ? BEST_PCT : d.pct;
            return (
              <div key={d.disco} className="flex items-center gap-2">
                <span className="w-14 shrink-0 text-[11px] font-semibold tabular-nums text-fg">
                  {d.disco}
                </span>
                <div className="h-4 flex-1 rounded bg-line/25">
                  <div
                    className={`h-4 rounded ${
                      capped
                        ? "bg-ok/70"
                        : d.pct > 20
                        ? "bg-danger/80"
                        : "bg-amber/80"
                    } ${reduce ? "" : "transition-all duration-700"}`}
                    style={{
                      width: seen ? `${(val / maxPct) * 100}%` : "0%",
                    }}
                  />
                </div>
                <span className="w-12 shrink-0 text-right text-[11px] tabular-nums text-muted">
                  {val.toFixed(1)}%
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <button
            onClick={() => setWhatIf((v) => !v)}
            aria-pressed={whatIf}
            className={`rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors ${
              whatIf
                ? "border-ok/50 bg-ok/10 text-ok"
                : "border-amber/50 bg-amber/10 text-amber hover:bg-amber/20"
            }`}
          >
            {whatIf
              ? "Back to reality"
              : "What if the worst four matched the best?"}
          </button>
          {whatIf && (
            <p className="text-sm tabular-nums">
              <span className="font-display text-xl font-extrabold text-ok">
                ~{FREED_GWH.toLocaleString()} GWh
              </span>{" "}
              <span className="text-muted">
                freed per year, an average of ~{FREED_MW} MW around the
                clock
              </span>
            </p>
          )}
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-faint">
          Losses measured (NEPRA SIR 2025). The what-if is derived from
          those rates and each company&apos;s reported sales volumes:
          bringing SEPCO, QESCO, PESCO and HESCO down to IESCO&apos;s
          8.6% saves the energy shown. Roughly half the evening gap,
          recovered without building anything.
        </p>
      </div>
    </section>
  );
}

/* ── chapter 5: the timing problem ───────────────────────────────────── */

function Timing() {
  const reduce = usePrefersReducedMotion();
  const [ref, seen] = useInView<HTMLDivElement>();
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
    <section className="mt-16">
      <Reveal>
        <p className={CHAPTER}>Chapter 5 · The timing problem</p>
        <h2 className={H2}>Peak demand moved to 11 at night</h2>
        <p className={PROSE}>
          Rooftop solar now serves the daytime quietly, so the hours the
          grid strains hardest have slid into the evening. 47 of the
          year&apos;s 50 highest-demand hours fall between 19:00 and
          01:00. Here is the peak day itself: national demand on top,
          and underneath it, to the same scale, everything the
          grid&apos;s solar fleet produced.
        </p>
      </Reveal>

      <div ref={ref} className="mt-5 rounded-2xl border border-line bg-panel p-5">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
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
              <text
                x={x(11)}
                y={yD(418) - 8}
                textAnchor="middle"
                fontSize={10}
                fill="#B45309"
              >
                grid solar, peak 418 MW. That bump.
              </text>
            </>
          )}
        </svg>
        <p className="mt-2 text-[11px] leading-relaxed text-faint">
          Measured: NPCC hourly demand and grid-solar output, 20 June 2025
          (the FY25 peak day). Rooftop solar is invisible to the grid
          operator and appears here only as the suppressed daytime demand.
        </p>
      </div>

      <Reveal>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel p-5">
          <p className="max-w-[52ch] text-sm leading-relaxed text-muted">
            The consequence is blunt: adding more solar does nothing for
            the evening shortfall, because the shortfall starts after
            sunset. Only storage or firm capacity moves it. Don&apos;t
            take this page&apos;s word for it.
          </p>
          <Link
            href="/explore?view=forecast"
            className="flex shrink-0 items-center gap-1.5 rounded-full border border-amber/50 bg-amber/10 px-4 py-2 text-xs font-semibold text-amber hover:bg-amber/20"
          >
            Try it in the peak-day simulator
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </Reveal>
    </section>
  );
}

/* ── chapter 6: when it all goes at once ─────────────────────────────── */

function Blackouts() {
  const reduce = usePrefersReducedMotion();
  const [ref, seen] = useInView<HTMLDivElement>();
  return (
    <section className="mt-16">
      <Reveal>
        <p className={CHAPTER}>Chapter 6 · When it all goes at once</p>
        <h2 className={H2}>The blackouts are a different animal</h2>
        <p className={PROSE}>
          The nationwide blackouts of January 2021 and January 2023 were
          not the evening squeeze this page has been describing. They
          happened in winter, at low demand, when the grid had plenty of
          power and lost its balance instead: the system split apart and
          shut itself down within minutes. A different failure, with a
          different fix, and outside what this project&apos;s model
          computes.
        </p>
        <p className={PROSE}>
          What the 2023 event shows best is the asymmetry. Collapse took
          about four minutes. Putting the country back together took more
          than twenty hours.
        </p>
      </Reveal>

      <div ref={ref} className="mt-5 rounded-2xl border border-line bg-panel p-5">
        <div className="space-y-3">
          <div>
            <div className="flex items-baseline justify-between text-xs">
              <span className="text-fg">Losing the grid</span>
              <span className="tabular-nums font-semibold text-danger">
                ~4 minutes
              </span>
            </div>
            <div className="mt-1 h-3.5 rounded bg-line/25">
              <div
                className={`h-3.5 rounded bg-danger ${
                  reduce ? "" : "transition-all duration-700"
                }`}
                style={{ width: seen ? "0.4%" : "0%", minWidth: 5 }}
              />
            </div>
          </div>
          <div>
            <div className="flex items-baseline justify-between text-xs">
              <span className="text-fg">Getting it back</span>
              <span className="tabular-nums font-semibold text-fg">
                20+ hours
              </span>
            </div>
            <div className="mt-1 h-3.5 rounded bg-line/25">
              <div
                className={`h-3.5 rounded bg-amber ${
                  reduce ? "" : "transition-all duration-1000"
                }`}
                style={{ width: seen ? "100%" : "0%" }}
              />
            </div>
          </div>
        </div>
        <p className="mt-2 text-[11px] text-faint">
          Both bars to the same time scale. Source: NEPRA inquiry report,
          23 January 2023.
        </p>
      </div>

      <p className="mt-10 text-[11px] leading-relaxed text-faint">
        Figures on this page: engine outputs and availability factors from
        this project&apos;s model; measured series from NPCC; losses,
        circular debt and transformer loading from NEPRA&apos;s State of
        Industry Report 2025; loss cost from the Pakistan Electricity
        Review 2025. Where a source does not state a number, this page
        says so instead of estimating one.
      </p>
    </section>
  );
}
