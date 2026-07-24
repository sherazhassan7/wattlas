"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Shuffle } from "lucide-react";

/* Fun facts about Pakistan's electricity system. Playful framing, real
   numbers. Every figure comes from the project's own data or its sourced
   documents; nothing is invented. Dry tone, no exaggeration: the strange
   part is that all of this is true. */

/* ── motion helpers (shared pattern with the failures view) ──────────── */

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
      (es) => es.some((e) => e.isIntersecting) && setSeen(true),
      { threshold: 0.3 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return [ref, seen];
}

function CountUp({
  to,
  decimals = 0,
  className,
}: {
  to: number;
  decimals?: number;
  className?: string;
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
      const f = Math.min(1, (t - t0) / 800);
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

/* ── building blocks ─────────────────────────────────────────────────── */

function Card({
  group,
  children,
}: {
  group: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-3 break-inside-avoid rounded-2xl border border-line bg-panel p-5 shadow-panel">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-amber">
        {group}
      </p>
      {children}
    </div>
  );
}

function Source({ children }: { children: React.ReactNode }) {
  return <p className="mt-3 text-[10px] text-faint">{children}</p>;
}

/* Guess with a slider, then reveal. The most engaging mechanic here. */
function GuessSlider({
  question,
  min,
  max,
  step = 1,
  unit,
  answer,
  answerLabel,
  context,
  source,
  group,
  format = (v: number) => v.toLocaleString(),
}: {
  question: string;
  min: number;
  max: number;
  step?: number;
  unit: string;
  answer: number;
  answerLabel?: string;
  context: string;
  source: string;
  group: string;
  format?: (v: number) => string;
}) {
  const [guess, setGuess] = useState((min + max) / 2);
  const [revealed, setRevealed] = useState(false);
  const off = Math.abs(guess - answer);
  const offPct = answer !== 0 ? Math.round((off / answer) * 100) : 0;
  return (
    <Card group={group}>
      <p className="mt-2 font-display text-base font-bold leading-snug text-fg">
        {question}
      </p>
      {!revealed ? (
        <>
          <div className="mt-4 flex items-baseline gap-2">
            <span className="font-display text-3xl font-extrabold tabular-nums text-fg">
              {format(guess)}
            </span>
            <span className="text-sm text-muted">{unit}</span>
          </div>
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={guess}
            onChange={(e) => setGuess(Number(e.target.value))}
            aria-label={question}
            className="mt-2 w-full accent-amber-600"
          />
          <button
            onClick={() => setRevealed(true)}
            className="mt-3 rounded-full border border-amber/50 bg-amber/10 px-4 py-1.5 text-xs font-semibold text-amber hover:bg-amber/20"
          >
            Lock it in
          </button>
        </>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-baseline gap-x-3">
            <CountUp
              to={answer}
              className="font-display text-4xl font-extrabold tabular-nums text-amber"
            />
            <span className="text-sm font-semibold text-amber">
              {answerLabel ?? unit}
            </span>
            <span className="text-xs tabular-nums text-faint">
              you said {format(guess)}
              {off < step
                ? ". Spot on."
                : offPct > 0 && offPct < 1000
                ? `, off by ${offPct}%`
                : ""}
            </span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-muted">{context}</p>
        </>
      )}
      <Source>{source}</Source>
    </Card>
  );
}

/* Guess from options, then reveal. */
function GuessChoice({
  question,
  options,
  answerIdx,
  context,
  source,
  group,
}: {
  question: string;
  options: string[];
  answerIdx: number;
  context: string;
  source: string;
  group: string;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  return (
    <Card group={group}>
      <p className="mt-2 font-display text-base font-bold leading-snug text-fg">
        {question}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-1.5">
        {options.map((o, i) => {
          const done = picked !== null;
          const isAnswer = i === answerIdx;
          const isPick = picked === i;
          return (
            <button
              key={o}
              disabled={done}
              onClick={() => setPicked(i)}
              className={`rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${
                done && isAnswer
                  ? "border-amber bg-amber/15 text-amber"
                  : done && isPick
                  ? "border-danger/50 bg-danger/5 text-danger line-through"
                  : done
                  ? "border-line text-faint"
                  : "border-line bg-elevated text-fg hover:border-amber/40"
              }`}
            >
              {o}
            </button>
          );
        })}
      </div>
      {picked !== null && (
        <p className="mt-3 text-xs leading-relaxed text-muted">
          {picked === answerIdx ? "Correct. " : ""}
          {context}
        </p>
      )}
      <Source>{source}</Source>
    </Card>
  );
}

/* Two quantities to one scale. For contrasts, not decoration. */
function CompareBars({
  headline,
  a,
  b,
  context,
  source,
  group,
  colorA = "bg-amber",
  colorB = "bg-line",
}: {
  headline: string;
  a: { label: string; value: number; display: string };
  b: { label: string; value: number; display: string };
  context: string;
  source: string;
  group: string;
  colorA?: string;
  colorB?: string;
}) {
  const reduce = usePrefersReducedMotion();
  const [ref, seen] = useInView<HTMLDivElement>();
  const max = Math.max(a.value, b.value);
  const bar = (
    row: { label: string; value: number; display: string },
    color: string
  ) => (
    <div>
      <div className="flex items-baseline justify-between text-xs">
        <span className="text-muted">{row.label}</span>
        <span className="font-semibold tabular-nums text-fg">
          {row.display}
        </span>
      </div>
      <div className="mt-1 h-3.5 rounded bg-line/25">
        <div
          className={`h-3.5 rounded ${color} transition-all duration-700`}
          style={{
            width: seen || reduce ? `${(row.value / max) * 100}%` : "0%",
            minWidth: 4,
          }}
        />
      </div>
    </div>
  );
  return (
    <Card group={group}>
      <p className="mt-2 font-display text-base font-bold leading-snug text-fg">
        {headline}
      </p>
      <div ref={ref} className="mt-4 space-y-3">
        {bar(a, colorA)}
        {bar(b, colorB)}
      </div>
      <p className="mt-3 text-xs leading-relaxed text-muted">{context}</p>
      <Source>{source}</Source>
    </Card>
  );
}

/* A big number and a line. */
function StatCard({
  value,
  decimals = 0,
  unit,
  headline,
  context,
  source,
  group,
}: {
  value: number;
  decimals?: number;
  unit: string;
  headline: string;
  context: string;
  source: string;
  group: string;
}) {
  return (
    <Card group={group}>
      <div className="mt-2 flex items-baseline gap-2">
        <CountUp
          to={value}
          decimals={decimals}
          className="font-display text-4xl font-extrabold tabular-nums text-fg"
        />
        <span className="text-sm font-semibold text-amber">{unit}</span>
      </div>
      <p className="mt-1.5 font-display text-base font-bold leading-snug text-fg">
        {headline}
      </p>
      <p className="mt-2 text-xs leading-relaxed text-muted">{context}</p>
      <Source>{source}</Source>
    </Card>
  );
}

/* The sun sets, the demand climbs. The central paradox, animated. */
function DayNightCard() {
  const reduce = usePrefersReducedMotion();
  const [ref, seen] = useInView<HTMLDivElement>();
  const [f, setF] = useState(0); // 0..1 sweep from 12:00 to 23:00
  useEffect(() => {
    if (!seen) return;
    if (reduce) return setF(1);
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 2600);
      setF(p);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [seen, reduce]);

  // measured FY25 peak-day shape, 12:00 to 23:00 (normalized to peak)
  const SHAPE = [0.7942, 0.817, 0.8475, 0.8831, 0.8888, 0.8829, 0.8633,
                 0.9071, 0.9343, 0.9463, 0.9722, 1.0];
  const W = 300;
  const H = 120;
  const n = Math.max(2, Math.ceil(f * SHAPE.length));
  const x = (i: number) => 14 + (i / (SHAPE.length - 1)) * (W - 28);
  const y = (v: number) => 14 + (1 - (v - 0.75) / 0.27) * (H - 44);
  const pts = SHAPE.slice(0, n)
    .map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`)
    .join(" ");
  // sun: high at 12:00, below horizon by ~19:00 (index 7)
  const sunT = Math.min(1, f / (7 / 11));
  const sunX = 14 + sunT * (W - 28) * (7 / 11);
  const sunY = 30 + sunT * sunT * 70;
  const hour = Math.round(12 + f * 11);

  return (
    <Card group="The evening">
      <p className="mt-2 font-display text-base font-bold leading-snug text-fg">
        Peak hour: eleven at night
      </p>
      <div ref={ref} className="mt-3 overflow-hidden rounded-lg bg-ink">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
          {/* sky dims with the sweep */}
          <rect width={W} height={H} fill="#0E1B2E" opacity={0.25 + 0.6 * f} />
          {/* horizon */}
          <line x1={0} x2={W} y1={H - 18} y2={H - 18}
                stroke="#ffffff" strokeOpacity={0.15} />
          {/* sun */}
          {sunY < H - 14 && (
            <circle cx={sunX} cy={sunY} r={8}
                    fill="#E8A13C" opacity={Math.max(0.25, 1 - sunT * 0.6)} />
          )}
          {/* demand trace */}
          <polyline points={pts} fill="none" stroke="#F0B429"
                    strokeWidth={2} strokeLinejoin="round" />
          <text x={14} y={H - 5} fontSize={8} fill="#ffffff" fillOpacity={0.5}>
            12:00
          </text>
          <text x={W - 14} y={H - 5} fontSize={8} textAnchor="end"
                fill="#ffffff" fillOpacity={0.5}>
            23:00
          </text>
          <text x={W - 14} y={16} fontSize={9} textAnchor="end"
                fill="#F0B429" className="tabular-nums">
            {hour}:00 {f >= 1 ? "· 29,201 MW" : ""}
          </text>
        </svg>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-muted">
        Pakistan&apos;s worst demand hour of FY25 came at 23:00 on 20 June.
        The sun had been down for four hours. Every solar panel in the
        country was producing nothing, and demand kept climbing anyway.
      </p>
      <Source>Measured: NPCC hourly series, FY2024-25 maximum.</Source>
    </Card>
  );
}

/* ── the page ────────────────────────────────────────────────────────── */

const GROUPS = [
  "All",
  "The sun",
  "The evening",
  "The wires",
  "Numbers that don't add up",
] as const;

export function FactsView() {
  const [filter, setFilter] = useState<(typeof GROUPS)[number]>("All");
  const [seed, setSeed] = useState(0);

  /* Cards as (group, element) pairs so filter and shuffle can work on
     them. Keys stay stable so reveal state survives re-order. */
  const cards: { g: (typeof GROUPS)[number]; key: string; el: React.ReactNode }[] = [
    {
      g: "The evening",
      key: "daynight",
      el: <DayNightCard />,
    },
    {
      g: "The evening",
      key: "top50",
      el: (
        <StatCard
          group="The evening"
          value={47}
          unit="of 50"
          headline="The year's biggest hours almost all come after dark"
          context="Of the 50 highest-demand hours in FY25, 47 fell between 19:00 and 01:00. Solar contribution in the top ten: zero, every time."
          source="Measured: NPCC hourly series, FY2024-25."
        />
      ),
    },
    {
      g: "The evening",
      key: "degc",
      el: (
        <GuessSlider
          group="The evening"
          question="One degree hotter adds how much national demand?"
          min={0}
          max={1000}
          step={10}
          unit="MW per °C"
          answer={377}
          context="Measured across ten years of demand and weather data. And that's the all-hours average: on a summer evening the response steepens to roughly three times as much."
          source="Derived: NPCC demand vs demand-weighted REWDP temperature, 26 to 40°C fit band; evening segment from the slider model."
        />
      ),
    },
    {
      g: "The sun",
      key: "imports",
      el: (
        <GuessSlider
          group="The sun"
          question="How much solar did Pakistan import in 2024?"
          min={0}
          max={25}
          step={0.5}
          unit="GW of panels"
          answer={17}
          format={(v) => v.toFixed(1).replace(/\.0$/, "")}
          context="Twice the year before, and enough to make Pakistan the world's third-largest importer of solar panels. Most of it never told the grid it arrived."
          source="Sourced: Ember import data, 2024."
        />
      ),
    },
    {
      g: "The sun",
      key: "rooftop",
      el: (
        <CompareBars
          group="The sun"
          headline="The rooftops now rival the power stations"
          a={{ label: "Utility-scale fleet", value: 41, display: "~41 GW" }}
          b={{ label: "Distributed solar (modelled)", value: 38, display: "~38 GW" }}
          colorB="bg-cat-gold"
          context="Estimated distributed solar is closing in on the size of the entire utility fleet. One of the two shows up in the control room."
          source="Sourced estimate: distributed solar modelled ~38 GW; utility fleet ~41 GW."
        />
      ),
    },
    {
      g: "The sun",
      key: "battery26",
      el: (
        <GuessChoice
          group="The sun"
          question="How many solar homes have a battery?"
          options={["1 in 3", "1 in 10", "1 in 26", "1 in 50"]}
          answerIdx={2}
          context="About one solar home in twenty-six stores anything. The other twenty-five go dark at sunset, exactly when the grid needs the help."
          source="Sourced: distributed solar and storage estimates."
        />
      ),
    },
    {
      g: "The sun",
      key: "battery220",
      el: (
        <StatCard
          group="The sun"
          value={220}
          unit="% in a year"
          headline="Battery imports took off anyway"
          context="Households discovered that solar alone doesn't cover the evening. The market figured out the grid's problem before the grid did."
          source="Sourced: import trade data."
        />
      ),
    },
    {
      g: "The sun",
      key: "qesco",
      el: (
        <CompareBars
          group="The sun"
          headline="The forecast that shrinks"
          a={{ label: "QESCO demand, FY2024-25", value: 1034, display: "1,034 MW" }}
          b={{ label: "QESCO forecast, FY2025-26", value: 660, display: "660 MW" }}
          colorB="bg-cat-gold"
          context="Quetta's DISCO is the only one whose official forecast falls, and by a third. Agricultural tube wells across Balochistan are converting to solar and leaving the grid bill behind."
          source="Measured: NTDC DISCO MTLF 2026-35, consolidated sheet."
        />
      ),
    },
    {
      g: "The wires",
      key: "corridors",
      el: (
        <StatCard
          group="The wires"
          value={24.7}
          decimals={1}
          unit="% at most"
          headline="The wires are the idle part"
          context="At the FY25 evening peak, no inter-provincial corridor runs above a quarter of its rated capacity. The busiest, KPK to Punjab, sits at 24.7%. The grid has room. The generators don't."
          source="Model: required transfers (zonal balance) vs measured PSS/E cut-set capacities."
        />
      ),
    },
    {
      g: "The wires",
      key: "hvdc",
      el: (
        <StatCard
          group="The wires"
          value={35}
          unit="% utilisation"
          headline="The flagship line runs at a third of capacity"
          context="The Matiari to Lahore HVDC is the biggest transmission investment in the country's history. It runs at about 35% utilisation, and has logged over 300 commutation failures."
          source="Sourced: NTDC operational reporting."
        />
      ),
    },
    {
      g: "The wires",
      key: "transformers",
      el: (
        <StatCard
          group="The wires"
          value={64}
          unit="%"
          headline="Two-thirds of the biggest transformers ran hot"
          context="64% of 500 kV transformers were overloaded at some point in FY25. New 500 kV grid stations added that year: none."
          source="Measured: NEPRA State of Industry Report 2025."
        />
      ),
    },
    {
      g: "The wires",
      key: "tarbela",
      el: (
        <StatCard
          group="The wires"
          value={482}
          unit="MW"
          headline="The giant lives with the minnow"
          context="Tarbela, the country's largest power station, sits in districts served by HAZECO, whose entire system peak is 482 MW. The dam can generate ten times what its host DISCO can sell."
          source="Model: plant-to-district assignment; measured MTLF DISCO peaks."
        />
      ),
    },
    {
      g: "Numbers that don't add up",
      key: "losses",
      el: (
        <GuessSlider
          group="Numbers that don't add up"
          question="In PESCO's territory, what share of delivered electricity is lost or never billed?"
          min={0}
          max={50}
          unit="%"
          answer={37.2}
          format={(v) => v.toFixed(0)}
          context="In Islamabad next door it's 8.6%. Same country, same grid, four and a half times the loss rate."
          source="Measured: NEPRA State of Industry Report 2025."
        />
      ),
    },
    {
      g: "Numbers that don't add up",
      key: "sales",
      el: (
        <CompareBars
          group="Numbers that don't add up"
          headline="Selling less power to more people"
          a={{ label: "Grid sales, FY22", value: 125, display: "125 TWh" }}
          b={{ label: "Grid sales, FY25", value: 111, display: "111 TWh" }}
          colorB="bg-cat-gold"
          context="Grid electricity sales fell 11% in three years while the population grew. The demand didn't vanish. It moved to rooftops and diesel."
          source="Sourced: NEPRA sales data, FY22 to FY25."
        />
      ),
    },
    {
      g: "Numbers that don't add up",
      key: "fourmin",
      el: (
        <CompareBars
          group="Numbers that don't add up"
          headline="Four minutes down, twenty hours up"
          a={{ label: "Restoring the grid, Jan 2023", value: 1200, display: "20+ hours" }}
          b={{ label: "Losing the grid", value: 4, display: "~4 minutes" }}
          colorA="bg-amber"
          colorB="bg-danger"
          context="The January 2023 blackout took about four minutes from first disturbance to nationwide black, and more than twenty hours to undo. The bars are to scale."
          source="Sourced: NEPRA inquiry report, 23 Jan 2023."
        />
      ),
    },
    {
      g: "Numbers that don't add up",
      key: "guddu",
      el: (
        <StatCard
          group="Numbers that don't add up"
          value={1}
          unit="second, roughly"
          headline="Faster than the dial"
          context="In the January 2021 event, grid frequency at Guddu went from 50 Hz to zero in under a second. Whatever the plan was, it needed to have been made earlier."
          source="Sourced: NEPRA inquiry report, Jan 2021."
        />
      ),
    },
  ];

  const shown = useMemo(() => {
    let list = filter === "All" ? cards : cards.filter((c) => c.g === filter);
    if (seed > 0) {
      // deterministic-ish shuffle from the seed so re-renders are stable
      list = [...list].sort((a, b) => {
        const h = (s: string) => {
          let acc = 7;
          const full = s + seed;
          for (let i = 0; i < full.length; i++)
            acc = (acc * 31 + full.charCodeAt(i)) | 0;
          return acc;
        };
        return h(a.key) - h(b.key);
      });
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, seed]);

  return (
    <div className="h-full overflow-y-auto px-4 py-5 sm:px-6">
      <div className="mx-auto max-w-[880px] pb-10">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-amber">
          Fun facts
        </p>
        <h1 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-fg sm:text-3xl">
          True things about Pakistan&apos;s grid
        </h1>
        <p className="mt-2 max-w-[62ch] text-sm leading-relaxed text-muted">
          All real, all sourced, several of them strange. Guess before you
          reveal; it&apos;s more fun and mildly humbling.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          {GROUPS.map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                filter === f
                  ? "border-amber/50 bg-amber/10 text-amber"
                  : "border-line text-muted hover:text-fg"
              }`}
            >
              {f}
            </button>
          ))}
          <button
            onClick={() => setSeed((s) => s + 1)}
            className="ml-auto flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-[11px] font-semibold text-muted hover:text-fg"
          >
            <Shuffle className="h-3 w-3" />
            Shuffle
          </button>
        </div>

        <div className="mt-4 sm:columns-2 sm:gap-3">
          {shown.map((c) => (
            <div key={c.key}>{c.el}</div>
          ))}
        </div>

        <p className="mt-6 text-[11px] leading-relaxed text-faint">
          Figures marked measured come from NPCC, NEPRA or NTDC records in
          the project data; model figures from the zonal balance engine;
          sourced figures from the documents named on each card. Nothing
          here is estimated for effect.
        </p>
      </div>
    </div>
  );
}
