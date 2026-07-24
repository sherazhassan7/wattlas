"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowDownUp,
  Cable,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Landmark,
  Map as MapIcon,
  PlugZap,
  Power,
  ShieldOff,
  Snowflake,
  Sun,
} from "lucide-react";

/* Grid Failures. Two different failure modes get conflated in public
   discussion: national blackouts are winter, low-load, stability events;
   daily load-shedding is a summer evening adequacy problem. The model
   addresses the second. Event accounts are sourced (NEPRA inquiry
   reports, SIR 2025); model numbers come from corridor_n1.json and the
   engine. No causes invented here. */

/* ── measured / sourced data ─────────────────────────────────────────── */

/* T&D losses, % of delivered electricity, NEPRA SIR 2025 (measured).
   HAZECO has no separate SIR row (carved out of PESCO). */
const LOSSES: { disco: string; pct: number }[] = [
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

/* Demand-suppression index (derived): station-peak sums over the
   consolidated DISCO peak. 1.06 to 1.445 is the normal diversity band. */
const SUPPRESSION: { disco: string; ratio: number; out: boolean }[] = [
  { disco: "MEPCO", ratio: 1.06, out: false },
  { disco: "FESCO", ratio: 1.15, out: false },
  { disco: "GEPCO", ratio: 1.17, out: false },
  { disco: "IESCO", ratio: 1.18, out: false },
  { disco: "TESCO", ratio: 1.37, out: false },
  { disco: "HESCO", ratio: 1.38, out: false },
  { disco: "SEPCO", ratio: 1.39, out: false },
  { disco: "LESCO", ratio: 1.45, out: false },
  { disco: "HAZECO", ratio: 1.54, out: true },
  { disco: "QESCO", ratio: 1.89, out: true },
  { disco: "PESCO", ratio: 2.02, out: true },
];
const BAND_LO = 1.06;
const BAND_HI = 1.445;

/* 23 Jan 2023 cascade, per the NEPRA inquiry account. */
const CASCADE = [
  {
    t: "Early morning",
    freq: 50.0,
    wobble: false,
    text:
      "A wind curtailment in the south lifts and roughly 500 MW of Thar-area wind comes online. The system is at winter low load, with most northern hydel at minimum.",
  },
  {
    t: "Minutes in",
    freq: 50.0,
    wobble: false,
    text:
      "The long AC corridor from Thar to Haveli Bahadur Shah, about 1,100 km, overloads. Voltage sags along it. Reactive compensation mid-corridor is insufficient, and Guddu unit 747 is already on forced outage.",
  },
  {
    t: "The spike",
    freq: 50.75,
    wobble: false,
    text:
      "System frequency rises to 50.75 Hz. The grid now has more generation than the winter load can absorb, concentrated in the south.",
  },
  {
    t: "The counter-move",
    freq: 50.75,
    wobble: false,
    text:
      "The operator cuts Ghazi-Barotha, one of only three plants on automatic generation control, from 580 MW to 250 MW to fight the frequency spike. The north loses a large share of its controllable generation.",
  },
  {
    t: "Oscillation",
    freq: 50.75,
    wobble: true,
    text:
      "Power swings start between the weakened north and the surplus south. The out-of-step protection that should split the system cleanly does not operate.",
  },
  {
    t: "Collapse",
    freq: 0,
    wobble: false,
    text:
      "A commutation failure hits the Lahore HVDC converter. The swing becomes unstable, north and south separate, and every plant in the country trips. From the wind pickup to nationwide black: about four minutes.",
  },
  {
    t: "Restoration",
    freq: 0,
    wobble: false,
    text:
      "Bringing the grid back takes more than 20 hours. Black-start units fail at several stations, and the control centre works through the restoration without functioning SCADA.",
  },
];

const STRUCTURAL = [
  {
    icon: Gauge,
    hook: "Frequency control lives on three hydel plants",
    body:
      "Automatic generation control exists only at Tarbela, Mangla and Ghazi-Barotha. In winter those plants run at minimum load, so the grid's frequency control is weakest in exactly the season it leans on it hardest.",
  },
  {
    icon: ShieldOff,
    hook: "Spinning reserve below grid-code levels",
    body:
      "The reserve the grid code requires to be spinning and ready is not maintained in practice. When a unit trips, there is less headroom to catch the frequency than the rules assume.",
  },
  {
    icon: ArrowDownUp,
    hook: "Winter power flows south to north, heavily",
    body:
      "Northern hydel output is low in winter, so the load centres in the north draw heavily over long corridors from the south. In that state, a single generation loss can drop frequency below tripping thresholds.",
  },
  {
    icon: PlugZap,
    hook: "Nobody is paid to hold up the voltage",
    body:
      "Independent power producers are reluctant to run machines highly excited to supply reactive power, which supports voltage. There is no real-time data to verify whether they do, and no contractual penalty if they don't.",
  },
  {
    icon: Cable,
    hook: "An HVDC link ahead of its AC support",
    body:
      "The Matiari to Lahore HVDC line was commissioned before the AC network reinforcement it depends on. More than 300 commutation failures have been recorded on it.",
  },
  {
    icon: Power,
    hook: "Black start keeps failing",
    body:
      "Restoration after a blackout depends on plants that can start with no grid. That capability has repeatedly failed at Tarbela, Mangla, Warsak and KAPCO, and the National Power Control Centre lacked working SCADA during restoration.",
  },
];

interface N1Corridor {
  kind: string;
  capacity_mw: number;
  base_flow_mw: number;
  classification: string;
  additional_unserved_total_mw: number;
  additional_unserved_by_zone_mw: Record<string, number>;
}

/* ── small helpers ───────────────────────────────────────────────────── */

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

function useInView<T extends HTMLElement>(): [React.RefObject<T>, boolean] {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setSeen(true);
      },
      { threshold: 0.25 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return [ref, seen];
}

function CountUp({
  to,
  decimals = 0,
  suffix = "",
  className,
}: {
  to: number;
  decimals?: number;
  suffix?: string;
  className?: string;
}) {
  const reduce = usePrefersReducedMotion();
  const [ref, seen] = useInView<HTMLSpanElement>();
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!seen) return;
    if (reduce) {
      setV(to);
      return;
    }
    const t0 = performance.now();
    const dur = 700;
    let raf = 0;
    const step = (t: number) => {
      const f = Math.min(1, (t - t0) / dur);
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
      {suffix}
    </span>
  );
}

const H2 = "font-display text-xl font-bold tracking-tight text-fg sm:text-2xl";
const KICKER =
  "text-[11px] font-semibold uppercase tracking-wider text-amber";

/* ── the view ────────────────────────────────────────────────────────── */

export function FailuresView({ onOpenGrid }: { onOpenGrid?: () => void }) {
  return (
    <div className="h-full overflow-y-auto px-4 py-5 sm:px-6">
      <div className="mx-auto max-w-[880px] pb-10">
        <p className={KICKER}>Grid failures</p>
        <h1 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-fg sm:text-3xl">
          Two ways the lights go out
        </h1>
        <p className="mt-3 max-w-[68ch] text-sm leading-relaxed text-muted">
          Pakistan&apos;s grid fails in two different ways, and they get
          conflated. The national blackouts that make headlines are winter
          events: low load, long transmission distances, a stability problem
          measured in seconds. The load-shedding people live with every day
          is a summer evening problem: not enough firm capacity at the
          hour demand peaks, measured in hours. Opposite regimes. This
          model addresses the second, not the first.
        </p>

        <RegimeCompare />
        <Cascade />
        <Structural />
        <ModelSection onOpenGrid={onOpenGrid} />
        <DailyFailure />
        <Institutional />
      </div>
    </div>
  );
}

/* ── the two regimes, side by side ───────────────────────────────────── */

const REGIMES = {
  winter: {
    icon: Snowflake,
    title: "The blackouts",
    tint: "text-cat-blue",
    ring: "border-cat-blue/50",
    season: "Winter, early morning",
    load: "Low: roughly 18,500 MW night-time levels",
    mechanism:
      "Stability. Long south-to-north corridors, weak frequency control, power swings between regions",
    fails: "The whole interconnected system, in seconds to minutes",
    covered: "Not covered by this model (no dynamics, no power flow)",
  },
  summer: {
    icon: Sun,
    title: "The load-shedding",
    tint: "text-amber",
    ring: "border-amber/60",
    season: "Summer, evening",
    load: "Peak: 29,201 MW measured at 23:00",
    mechanism:
      "Adequacy. Solar output is zero at the binding hour and firm capacity falls 1,673 MW short",
    fails: "Specific regions, for hours at a time, night after night",
    covered: "This is the regime the model computes",
  },
} as const;

function RegimeCompare() {
  const [side, setSide] = useState<"winter" | "summer">("winter");
  return (
    <section className="mt-6">
      <div className="grid gap-3 sm:grid-cols-2">
        {(Object.keys(REGIMES) as ("winter" | "summer")[]).map((k) => {
          const r = REGIMES[k];
          const active = side === k;
          return (
            <button
              key={k}
              onClick={() => setSide(k)}
              aria-pressed={active}
              className={`rounded-xl border p-4 text-left transition-all ${
                active
                  ? `${r.ring} bg-panel shadow-panel`
                  : "border-line bg-panel/40 opacity-60 hover:opacity-90"
              }`}
            >
              <div className="flex items-center gap-2">
                <r.icon className={`h-5 w-5 ${r.tint}`} strokeWidth={1.75} />
                <span className="font-display text-base font-semibold text-fg">
                  {r.title}
                </span>
              </div>
              <dl className="mt-3 space-y-2 text-xs leading-relaxed">
                {(
                  [
                    ["Season", r.season],
                    ["Load", r.load],
                    ["Mechanism", r.mechanism],
                    ["What fails", r.fails],
                  ] as const
                ).map(([k2, v]) => (
                  <div key={k2}>
                    <dt className="text-[10px] font-semibold uppercase tracking-wider text-faint">
                      {k2}
                    </dt>
                    <dd className="text-muted">{v}</dd>
                  </div>
                ))}
              </dl>
              <p
                className={`mt-3 rounded-md px-2 py-1.5 text-[11px] ${
                  k === "summer"
                    ? "bg-amber/10 text-amber"
                    : "bg-elevated text-faint"
                }`}
              >
                {r.covered}
              </p>
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-faint">
        Tap either side to bring it forward. Event accounts from NEPRA
        inquiry reports; the 23:00 figures are the engine&apos;s measured
        anchor and modelled balance.
      </p>
    </section>
  );
}

/* ── the 23 Jan 2023 cascade, step by step ───────────────────────────── */

function Cascade() {
  const [step, setStep] = useState(0);
  const reduce = usePrefersReducedMotion();
  const s = CASCADE[step];

  // frequency trace up to the current step
  const W = 320;
  const H = 84;
  const x = (i: number) => 12 + (i / (CASCADE.length - 1)) * (W - 24);
  const y = (f: number) => 10 + ((51.0 - f) / 51.0) * (H - 22);
  const pts = CASCADE.slice(0, step + 1)
    .map((c, i) => `${x(i).toFixed(1)},${y(c.freq).toFixed(1)}`)
    .join(" ");

  return (
    <section className="mt-10">
      <p className={KICKER}>Section 1 · The collapses</p>
      <h2 className={`${H2} mt-1`}>23 January 2023, in seven steps</h2>
      <p className="mt-2 max-w-[68ch] text-sm text-muted">
        The best-documented of the national blackouts. Step through what the
        NEPRA inquiry found.
      </p>

      <div className="mt-4 grid gap-3 lg:grid-cols-[1fr_320px]">
        {/* step text */}
        <div className="rounded-xl border border-line bg-panel p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-faint">
              Step {step + 1} of {CASCADE.length} · {s.t}
            </span>
            <div className="flex gap-1">
              <button
                onClick={() => setStep((v) => Math.max(0, v - 1))}
                disabled={step === 0}
                aria-label="Previous step"
                className="grid h-7 w-7 place-items-center rounded-full border border-line text-muted hover:text-fg disabled:opacity-30"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                onClick={() =>
                  setStep((v) => Math.min(CASCADE.length - 1, v + 1))
                }
                disabled={step === CASCADE.length - 1}
                aria-label="Next step"
                className="grid h-7 w-7 place-items-center rounded-full border border-amber/50 bg-amber/10 text-amber hover:bg-amber/20 disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
          <p className="mt-3 min-h-[7.5rem] text-sm leading-relaxed text-fg">
            {s.text}
          </p>
          <div className="mt-2 flex gap-1.5">
            {CASCADE.map((_, i) => (
              <button
                key={i}
                onClick={() => setStep(i)}
                aria-label={`Go to step ${i + 1}`}
                className={`h-1.5 flex-1 rounded-full transition-colors ${
                  i <= step ? "bg-amber" : "bg-line"
                }`}
              />
            ))}
          </div>
        </div>

        {/* frequency readout */}
        <div className="rounded-xl border border-line bg-ink p-4 text-white">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-white/50">
            System frequency
          </p>
          <p
            className={`font-display text-4xl font-extrabold tabular-nums ${
              s.freq === 0
                ? "text-danger"
                : s.freq > 50.2
                ? "text-warn"
                : "text-white"
            } ${s.wobble && !reduce ? "animate-pulse" : ""}`}
          >
            {s.freq.toFixed(2)}
            <span className="ml-1 text-base font-semibold text-white/60">
              Hz
            </span>
          </p>
          <p className="text-[10px] text-white/45">
            {s.wobble
              ? "oscillating between regions"
              : s.freq === 0
              ? step === CASCADE.length - 1
                ? "restoration underway"
                : "nationwide blackout"
              : "nominal is 50.00"}
          </p>
          <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full">
            <line
              x1={12}
              x2={W - 12}
              y1={y(50)}
              y2={y(50)}
              stroke="#ffffff"
              strokeOpacity={0.18}
              strokeDasharray="3,3"
            />
            <text x={W - 12} y={y(50) - 3} textAnchor="end" fontSize={8} fill="#ffffff" fillOpacity={0.4}>
              50 Hz
            </text>
            <polyline
              points={pts}
              fill="none"
              stroke="#E8A13C"
              strokeWidth={1.8}
              strokeLinejoin="round"
            />
            <circle
              cx={x(step)}
              cy={y(s.freq)}
              r={3}
              fill={s.freq === 0 ? "#D64545" : "#E8A13C"}
            />
          </svg>
        </div>
      </div>

      {/* four minutes vs twenty hours */}
      <div className="mt-4 rounded-xl border border-line bg-panel p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-faint">
          Failing is fast. Recovering is not.
        </p>
        <div className="mt-3 space-y-3">
          <div>
            <div className="flex items-baseline justify-between text-xs">
              <span className="text-fg">Collapse</span>
              <span className="tabular-nums font-semibold text-danger">
                ~4 minutes
              </span>
            </div>
            <div className="mt-1 h-3 rounded bg-line/40">
              <div
                className="h-3 rounded bg-danger"
                style={{ width: "0.4%", minWidth: 5 }}
              />
            </div>
          </div>
          <div>
            <div className="flex items-baseline justify-between text-xs">
              <span className="text-fg">Restoration</span>
              <span className="tabular-nums font-semibold text-fg">
                20+ hours
              </span>
            </div>
            <div className="mt-1 h-3 rounded bg-line/40">
              <div className="h-3 w-full rounded bg-amber" />
            </div>
          </div>
        </div>
        <p className="mt-2 text-[11px] text-faint">
          Bars to the same time scale. Four minutes is the sliver.
        </p>
      </div>

      {/* the other two events */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-line bg-panel/60 p-4">
          <p className="font-display text-sm font-semibold text-fg">
            January 2021
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-muted">
            A fault at Guddu during maintenance. Frequency went from 50 Hz
            to zero in under a second at the plant, and the disturbance
            cascaded nationwide.
          </p>
        </div>
        <div className="rounded-xl border border-line bg-panel/60 p-4">
          <p className="font-display text-sm font-semibold text-fg">
            October 2022
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-muted">
            Two 500 kV towers collapsed, tripping Thar coal units and
            Karachi&apos;s nuclear plants. A hardware failure rather than a
            swing, but the same fragile margins underneath.
          </p>
        </div>
      </div>
      <p className="mt-3 rounded-lg border border-warn/30 bg-warn/5 px-3 py-2.5 text-xs leading-relaxed text-muted">
        2021 and 2023 were the same failure at heart: the north and south
        of the grid separated in an unstable swing, and each half then
        collapsed on its own.
      </p>
    </section>
  );
}

/* ── why it keeps happening ──────────────────────────────────────────── */

function Structural() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section className="mt-10">
      <p className={KICKER}>Section 2 · Why it keeps happening</p>
      <h2 className={`${H2} mt-1`}>Six structural weaknesses, sourced</h2>
      <div className="mt-4 space-y-2">
        {STRUCTURAL.map((c, i) => {
          const isOpen = open === i;
          return (
            <div
              key={c.hook}
              className={`rounded-xl border transition-colors ${
                isOpen ? "border-amber/40 bg-panel" : "border-line bg-panel/50"
              }`}
            >
              <button
                onClick={() => setOpen(isOpen ? null : i)}
                aria-expanded={isOpen}
                className="flex w-full items-center gap-3 px-4 py-3 text-left"
              >
                <c.icon
                  className={`h-5 w-5 shrink-0 ${
                    isOpen ? "text-amber" : "text-muted"
                  }`}
                  strokeWidth={1.75}
                />
                <span className="flex-1 text-sm font-semibold text-fg">
                  {c.hook}
                </span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-faint transition-transform ${
                    isOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
              {isOpen && (
                <p className="px-4 pb-4 pl-12 text-sm leading-relaxed text-muted">
                  {c.body}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ── what the model can show ─────────────────────────────────────────── */

function ModelSection({ onOpenGrid }: { onOpenGrid?: () => void }) {
  const [n1, setN1] = useState<Record<string, N1Corridor> | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => {
    fetch("/data/corridor_n1.json")
      .then((r) => r.json())
      .then((d) => setN1(d.corridors))
      .catch(() => setN1(null));
  }, []);

  const entries = useMemo(
    () =>
      n1
        ? Object.entries(n1).sort(
            ([, a], [, b]) =>
              (b.classification === "critical" ? 1 : 0) -
              (a.classification === "critical" ? 1 : 0)
          )
        : [],
    [n1]
  );

  return (
    <section className="mt-10">
      <p className={KICKER}>Section 3 · What the model can show</p>
      <h2 className={`${H2} mt-1`}>
        Lose any one corridor. Who goes dark?
      </h2>
      <p className="mt-2 max-w-[68ch] text-sm leading-relaxed text-muted">
        The model removes each inter-provincial corridor in turn and asks
        whether the rest of the grid can still deliver the evening peak.
        This is zonal energy-balance adequacy under single-element loss,
        not a stability study: it tests the summer evening regime, while
        the blackouts above happen in the winter low-load regime it does
        not cover.
      </p>
      {!n1 ? (
        <p className="mt-4 text-xs text-muted">Corridor data unavailable.</p>
      ) : (
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {entries.map(([id, c]) => {
            const critical = c.classification === "critical";
            const openCard = sel === id;
            return (
              <button
                key={id}
                onClick={() => setSel(openCard ? null : id)}
                aria-expanded={openCard}
                className={`rounded-xl border p-3.5 text-left transition-colors ${
                  critical
                    ? "border-danger/50 bg-danger/[0.04]"
                    : openCard
                    ? "border-amber/40 bg-panel"
                    : "border-line bg-panel/50 hover:border-amber/30"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-fg">
                    {id.replace("<->", " ↔ ")}
                  </span>
                  <span
                    className={`pill ${
                      critical
                        ? "bg-danger/10 text-danger"
                        : "bg-ok/10 text-ok"
                    }`}
                  >
                    {critical ? "critical" : "absorbed"}
                  </span>
                </div>
                {openCard && (
                  <dl className="mt-2.5 space-y-1 text-xs tabular-nums text-muted">
                    <div className="flex justify-between">
                      <dt>Capacity</dt>
                      <dd>{Math.round(c.capacity_mw).toLocaleString()} {c.kind === "hvdc" ? "MW" : "MVA"}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>Base flow at the peak</dt>
                      <dd>{Math.round(c.base_flow_mw).toLocaleString()} MW</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>If it is lost</dt>
                      <dd className={critical ? "font-semibold text-danger" : "text-ok"}>
                        {critical
                          ? `${Math.round(
                              c.additional_unserved_total_mw
                            ).toLocaleString()} MW strands (${Object.entries(
                              c.additional_unserved_by_zone_mw
                            )
                              .map(
                                ([z, v]) => `${z} ${Math.round(v)}`
                              )
                              .join(", ")})`
                          : "rest of the grid covers it"}
                      </dd>
                    </div>
                  </dl>
                )}
              </button>
            );
          })}
        </div>
      )}
      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="text-[11px] text-faint">
          Capacities measured (PSS/E cut-sets); flows and outcomes derived
          (zonal balance, FY25 evening peak).
        </p>
        {onOpenGrid && (
          <button
            onClick={onOpenGrid}
            className="flex shrink-0 items-center gap-1.5 rounded-full border border-amber/40 bg-amber/10 px-3 py-1.5 text-xs font-semibold text-amber hover:bg-amber/20"
          >
            <MapIcon className="h-3.5 w-3.5" />
            Click them on the Grid view
          </button>
        )}
      </div>
    </section>
  );
}

/* ── the daily failure ───────────────────────────────────────────────── */

function DailyFailure() {
  const [sel, setSel] = useState<string | null>(null);
  const reduce = usePrefersReducedMotion();
  const [chartRef, chartSeen] = useInView<HTMLDivElement>();
  const maxPct = LOSSES[0].pct;

  return (
    <section className="mt-10">
      <p className={KICKER}>Section 4 · The daily failure</p>
      <h2 className={`${H2} mt-1`}>The evening gap, and who feels it</h2>

      {/* the gap */}
      <div className="mt-4 rounded-xl border border-line bg-ink p-5 text-white">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <CountUp
            to={1673}
            className="font-display text-5xl font-extrabold tabular-nums text-amber-light"
          />
          <span className="text-lg font-semibold text-amber-light">MW</span>
          <span className="text-sm text-white/80">
            short at 23:00 on the FY25 peak evening
          </span>
        </div>
        <p className="mt-2 max-w-[64ch] text-xs leading-relaxed text-white/60">
          Measured demand of 29,201 MW against the engine&apos;s modelled
          available supply. Every solar panel in the country produces
          nothing at that hour, so the gap is met by shedding load,
          region by region.
        </p>
      </div>

      {/* T&D losses */}
      <div ref={chartRef} className="mt-4 rounded-xl border border-line bg-panel p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-faint">
          Share of delivered electricity lost or unbilled · measured, SIR 2025
        </p>
        <p className="mt-1 text-xs text-muted">
          Same country, same grid. The spread is the story. Tap a bar for
          detail.
        </p>
        <div className="mt-3 space-y-1.5">
          {LOSSES.map((d) => {
            const active = sel === d.disco;
            const bad = d.pct > 20;
            return (
              <button
                key={d.disco}
                onClick={() => setSel(active ? null : d.disco)}
                className="block w-full text-left"
              >
                <div className="flex items-center gap-2">
                  <span className="w-14 shrink-0 text-[11px] font-semibold tabular-nums text-fg">
                    {d.disco}
                  </span>
                  <div className="h-4 flex-1 rounded bg-line/30">
                    <div
                      className={`h-4 rounded transition-all duration-700 ${
                        bad ? "bg-danger/80" : "bg-amber/80"
                      } ${active ? "outline outline-2 outline-fg/40" : ""}`}
                      style={{
                        width:
                          chartSeen || reduce
                            ? `${(d.pct / maxPct) * 100}%`
                            : "0%",
                      }}
                    />
                  </div>
                  <span className="w-12 shrink-0 text-right text-[11px] tabular-nums text-muted">
                    {d.pct.toFixed(1)}%
                  </span>
                </div>
                {active && (
                  <p className="ml-16 mt-1 text-[11px] leading-snug text-faint">
                    {d.disco === "PESCO" &&
                      "Peshawar's DISCO. More than a third of what enters its wires is never billed."}
                    {d.disco === "SEPCO" &&
                      "Sukkur's DISCO, the highest loss rate in the country."}
                    {d.disco === "QESCO" &&
                      "Quetta's DISCO, serving sparse agricultural load across Balochistan."}
                    {d.disco === "HESCO" &&
                      "Hyderabad's DISCO."}
                    {d.disco === "IESCO" &&
                      "Islamabad's DISCO, the benchmark at the other end."}
                    {!["PESCO", "SEPCO", "QESCO", "HESCO", "IESCO"].includes(
                      d.disco
                    ) && "Measured FY2024-25 transmission and distribution losses."}
                  </p>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* suppression index */}
      <div className="mt-4 rounded-xl border border-line bg-panel p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-faint">
          Demand suppression index · derived
        </p>
        <p className="mt-1 max-w-[68ch] text-xs leading-relaxed text-muted">
          Add up each DISCO&apos;s individual station peaks and divide by
          its official system peak. Normal diversity puts that ratio
          between 1.06 and 1.44: stations don&apos;t all peak at once. Two
          companies break out of the band, which is what systematic
          load-shedding looks like in the data.
        </p>
        <div className="relative mt-6 h-16">
          {/* axis */}
          <div className="absolute inset-x-0 top-7 h-px bg-line" />
          {/* band */}
          <div
            className="absolute top-4 h-7 rounded bg-ok/10"
            style={{
              left: `${((BAND_LO - 1.0) / 1.1) * 100}%`,
              width: `${((BAND_HI - BAND_LO) / 1.1) * 100}%`,
            }}
          />
          {SUPPRESSION.map((d) => (
            <div
              key={d.disco}
              className="group absolute top-0"
              style={{ left: `${((d.ratio - 1.0) / 1.1) * 100}%` }}
            >
              <span
                className={`absolute top-5 block h-3.5 w-3.5 -translate-x-1/2 rounded-full border-2 border-panel ${
                  d.out ? "bg-danger" : "bg-ok/70"
                }`}
              />
              <span
                className={`absolute top-10 -translate-x-1/2 whitespace-nowrap text-[9px] tabular-nums ${
                  d.out ? "font-semibold text-danger" : "text-faint opacity-0 group-hover:opacity-100"
                }`}
              >
                {d.disco} {d.ratio.toFixed(2)}
              </span>
            </div>
          ))}
          <span className="absolute left-0 top-0 text-[9px] tabular-nums text-faint">
            1.0
          </span>
          <span className="absolute right-0 top-0 text-[9px] tabular-nums text-faint">
            2.1
          </span>
          <span
            className="absolute top-0 -translate-x-1/2 text-[9px] text-ok/80"
            style={{ left: `${((1.25 - 1.0) / 1.1) * 100}%` }}
          >
            normal band
          </span>
        </div>
        <p className="mt-3 text-[11px] leading-snug text-faint">
          PESCO at 2.02 is the strongest suppression signal in the data.
          QESCO&apos;s 1.89 is partly administrative: agricultural tube
          wells converting to solar are removed from its official demand.
        </p>
      </div>

      {/* transformers */}
      <div className="mt-4 rounded-xl border border-line bg-panel p-4">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <CountUp
            to={64}
            suffix="%"
            className="font-display text-4xl font-extrabold tabular-nums text-danger"
          />
          <span className="text-sm text-fg">
            of 500 kV transformers ran overloaded in FY25
          </span>
        </div>
        <div className="mt-2 h-3 max-w-md rounded bg-line/40">
          <div className="h-3 rounded bg-danger/70" style={{ width: "64%" }} />
        </div>
        <p className="mt-2 max-w-[64ch] text-[11px] leading-snug text-faint">
          No new 500 kV grid stations were added that year (SIR 2025).
          Transformer loading is finer than this model&apos;s zonal
          resolution, so this is a sourced finding, not a model result.
        </p>
      </div>
    </section>
  );
}

/* ── the institutional layer ─────────────────────────────────────────── */

function Institutional() {
  return (
    <section className="mt-10">
      <p className={KICKER}>Section 5 · The institutional layer</p>
      <h2 className={`${H2} mt-1`}>Nobody in command</h2>
      <div className="mt-4 rounded-xl border border-line bg-panel p-5">
        <div className="flex flex-wrap items-center gap-2">
          {["NTDC", "NEPRA", "System operator", "Ministry"].map((org, i) => (
            <span key={org} className="flex items-center gap-2">
              <span className="rounded-lg border border-line bg-elevated px-3 py-1.5 text-xs font-semibold text-fg">
                <Landmark className="mr-1.5 inline h-3.5 w-3.5 text-muted" />
                {org}
              </span>
              {i < 3 && (
                <Activity className="h-4 w-4 text-danger/60" strokeWidth={1.5} />
              )}
            </span>
          ))}
        </div>
        <p className="mt-4 max-w-[68ch] text-sm leading-relaxed text-muted">
          NEPRA&apos;s inquiry into the 2023 breakdown attributed it partly
          to poor coordination and the absence of unity of command across
          NTDC, NEPRA and the other institutions involved, along with a
          shortage of experts. The transmission operator ran for years
          without a permanent managing director.
        </p>
        <p className="mt-3 text-[11px] text-faint">
          Source: NEPRA inquiry report into the 23 January 2023 power
          breakdown.
        </p>
      </div>
    </section>
  );
}
