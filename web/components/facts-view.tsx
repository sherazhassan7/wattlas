"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

/* Fun facts about Pakistan's electricity system, as a scroll journey in
   four acts. The spine is guess-then-reveal: six numbers to guess, a
   running score, a shareable result at the end. Every figure comes from
   the project's own data or its sourced documents; nothing is invented,
   least of all for a laugh. */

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

function Rise({ children }: { children: React.ReactNode }) {
  const reduce = usePrefersReducedMotion();
  const [ref, seen] = useInView<HTMLDivElement>(0.15);
  return (
    <div
      ref={ref}
      className="transition-all duration-500"
      style={
        reduce
          ? undefined
          : {
              opacity: seen ? 1 : 0,
              transform: seen ? "none" : "translateY(16px)",
            }
      }
    >
      {children}
    </div>
  );
}

/* ── shared card chrome ──────────────────────────────────────────────── */

function Card({
  accent,
  children,
}: {
  accent: string;
  children: React.ReactNode;
}) {
  return (
    <Rise>
      <div className="relative mt-4 overflow-hidden rounded-2xl border border-line bg-panel p-5 shadow-panel">
        <span className={`absolute inset-x-0 top-0 h-1 ${accent}`} />
        {children}
      </div>
    </Rise>
  );
}

function Source({ children }: { children: React.ReactNode }) {
  return <p className="mt-3 text-[10px] text-faint">{children}</p>;
}

/* ── scoring ─────────────────────────────────────────────────────────── */

type ScoreFn = (key: string, accuracy: number) => void;

/* Guess with a slider. Accuracy: lose two points per percent of the
   slider's range you were off by. */
function GuessSlider({
  question,
  min,
  max,
  step = 1,
  unit,
  answer,
  context,
  source,
  accent,
  onScore,
  id,
  format = (v: number) => v.toLocaleString(),
  after,
}: {
  question: string;
  min: number;
  max: number;
  step?: number;
  unit: string;
  answer: number;
  context: string;
  source: string;
  accent: string;
  onScore: ScoreFn;
  id: string;
  format?: (v: number) => string;
  after?: React.ReactNode;
}) {
  const [guess, setGuess] = useState((min + max) / 2);
  const [revealed, setRevealed] = useState(false);
  const off = Math.abs(guess - answer);
  const acc = Math.max(0, Math.round(100 - (off / (max - min)) * 200));
  return (
    <Card accent={accent}>
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-faint">
        Guess it
      </p>
      <p className="mt-1.5 font-display text-lg font-bold leading-snug text-fg">
        {question}
      </p>
      {!revealed ? (
        <>
          <div className="mt-4 flex items-baseline gap-2">
            <span className="font-display text-4xl font-extrabold tabular-nums text-fg">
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
            onClick={() => {
              setRevealed(true);
              onScore(id, acc);
            }}
            className="mt-3 rounded-full border border-amber/50 bg-amber/10 px-5 py-2 text-xs font-bold text-amber hover:bg-amber/20"
          >
            Lock it in
          </button>
        </>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-baseline gap-x-3">
            <CountUp
              to={answer}
              decimals={Number.isInteger(answer) ? 0 : 1}
              className="font-display text-5xl font-extrabold tabular-nums text-amber"
            />
            <span className="text-sm font-semibold text-amber">{unit}</span>
          </div>
          <p className="mt-1 text-xs tabular-nums text-faint">
            You said {format(guess)}.{" "}
            {off < step ? "Spot on. Suspicious, frankly." : `Accuracy ${acc}%.`}
          </p>
          <p className="mt-2 text-sm leading-relaxed text-muted">{context}</p>
          {after}
        </>
      )}
      <Source>{source}</Source>
    </Card>
  );
}

function GuessChoice({
  question,
  options,
  answerIdx,
  context,
  source,
  accent,
  onScore,
  id,
}: {
  question: string;
  options: string[];
  answerIdx: number;
  context: string;
  source: string;
  accent: string;
  onScore: ScoreFn;
  id: string;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  return (
    <Card accent={accent}>
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-faint">
        Guess it
      </p>
      <p className="mt-1.5 font-display text-lg font-bold leading-snug text-fg">
        {question}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {options.map((o, i) => {
          const done = picked !== null;
          const isAnswer = i === answerIdx;
          const isPick = picked === i;
          return (
            <button
              key={o}
              disabled={done}
              onClick={() => {
                setPicked(i);
                onScore(id, i === answerIdx ? 100 : 25);
              }}
              className={`rounded-xl border px-3 py-2.5 text-sm font-bold transition-colors ${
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
        <p className="mt-3 text-sm leading-relaxed text-muted">
          {picked === answerIdx ? "Correct. " : ""}
          {context}
        </p>
      )}
      <Source>{source}</Source>
    </Card>
  );
}

function CompareBars({
  headline,
  rows,
  context,
  source,
  accent,
  colors,
}: {
  headline: string;
  rows: { label: string; value: number; display: string }[];
  context: string;
  source: string;
  accent: string;
  colors: string[];
}) {
  const reduce = usePrefersReducedMotion();
  const [ref, seen] = useInView<HTMLDivElement>();
  const max = Math.max(...rows.map((r) => r.value));
  return (
    <Card accent={accent}>
      <p className="font-display text-lg font-bold leading-snug text-fg">
        {headline}
      </p>
      <div ref={ref} className="mt-4 space-y-3">
        {rows.map((r, i) => (
          <div key={r.label}>
            <div className="flex items-baseline justify-between text-xs">
              <span className="text-muted">{r.label}</span>
              <span className="font-bold tabular-nums text-fg">
                {r.display}
              </span>
            </div>
            <div className="mt-1 h-4 rounded-md bg-line/25">
              <div
                className={`h-4 rounded-md ${colors[i % colors.length]} ${
                  reduce ? "" : "transition-all duration-700"
                }`}
                style={{
                  width: seen || reduce ? `${(r.value / max) * 100}%` : "0%",
                  minWidth: 4,
                }}
              />
            </div>
          </div>
        ))}
      </div>
      <p className="mt-3 text-sm leading-relaxed text-muted">{context}</p>
      <Source>{source}</Source>
    </Card>
  );
}

function StatCard({
  value,
  decimals = 0,
  unit,
  headline,
  context,
  source,
  accent,
}: {
  value: number;
  decimals?: number;
  unit: string;
  headline: string;
  context: string;
  source: string;
  accent: string;
}) {
  return (
    <Card accent={accent}>
      <div className="flex items-baseline gap-2">
        <CountUp
          to={value}
          decimals={decimals}
          className="font-display text-5xl font-extrabold tabular-nums text-fg"
        />
        <span className="text-sm font-bold text-amber">{unit}</span>
      </div>
      <p className="mt-2 font-display text-lg font-bold leading-snug text-fg">
        {headline}
      </p>
      <p className="mt-2 text-sm leading-relaxed text-muted">{context}</p>
      <Source>{source}</Source>
    </Card>
  );
}

/* ── the day-night centrepiece (act 2) ───────────────────────────────── */

function DayNight() {
  const reduce = usePrefersReducedMotion();
  const [ref, seen] = useInView<HTMLDivElement>(0.4);
  const [f, setF] = useState(0);
  useEffect(() => {
    if (!seen) return;
    if (reduce) return setF(1);
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 3000);
      setF(p);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [seen, reduce]);

  const SHAPE = [0.7942, 0.817, 0.8475, 0.8831, 0.8888, 0.8829, 0.8633,
                 0.9071, 0.9343, 0.9463, 0.9722, 1.0];
  const W = 640;
  const H = 240;
  const n = Math.max(2, Math.ceil(f * SHAPE.length));
  const x = (i: number) => 24 + (i / (SHAPE.length - 1)) * (W - 48);
  const y = (v: number) => 30 + (1 - (v - 0.75) / 0.27) * (H - 90);
  const pts = SHAPE.slice(0, n)
    .map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`)
    .join(" ");
  const sunT = Math.min(1, f / (7 / 11));
  const sunX = 24 + sunT * (W - 48) * (7 / 11);
  const sunY = 55 + sunT * sunT * 150;
  const hour = Math.round(12 + f * 11);

  return (
    <Rise>
      <div
        ref={ref}
        className="mt-4 overflow-hidden rounded-2xl border border-line bg-ink p-5 text-white shadow-panel"
      >
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-amber-light">
          The whole thesis, in one picture
        </p>
        <p className="mt-1.5 font-display text-xl font-extrabold leading-snug sm:text-2xl">
          The sun goes down. Demand goes up.
        </p>
        <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 w-full">
          <rect width={W} height={H} rx={12} fill="#0E1B2E"
                opacity={0.25 + 0.6 * f} />
          <line x1={0} x2={W} y1={H - 36} y2={H - 36}
                stroke="#ffffff" strokeOpacity={0.15} />
          {sunY < H - 30 && (
            <circle cx={sunX} cy={sunY} r={14} fill="#E8A13C"
                    opacity={Math.max(0.25, 1 - sunT * 0.6)} />
          )}
          <polyline points={pts} fill="none" stroke="#F0B429"
                    strokeWidth={3} strokeLinejoin="round"
                    strokeLinecap="round" />
          <text x={24} y={H - 12} fontSize={12} fill="#ffffff"
                fillOpacity={0.5}>
            noon
          </text>
          <text x={W - 24} y={H - 12} fontSize={12} textAnchor="end"
                fill="#ffffff" fillOpacity={0.5}>
            23:00
          </text>
          <text x={W - 24} y={30} fontSize={14} textAnchor="end"
                fill="#F0B429" fontWeight={700} className="tabular-nums">
            {hour}:00{f >= 1 ? " · 29,201 MW" : ""}
          </text>
        </svg>
        <p className="mt-3 max-w-[60ch] text-sm leading-relaxed text-white/70">
          The measured shape of Pakistan&apos;s record demand day, 20 June
          2025. The peak arrives at 23:00, four hours after sunset, when
          every solar panel in the country is producing nothing. Rooftop
          panels quietly carry the daytime, which is exactly why the hard
          part moved to night.
        </p>
        <p className="mt-3 text-[10px] text-white/40">
          Measured: NPCC hourly series, FY2024-25 maximum.
        </p>
      </div>
    </Rise>
  );
}

/* ── act header ──────────────────────────────────────────────────────── */

function ActHeader({
  n,
  title,
  sub,
  accent,
}: {
  n: string;
  title: string;
  sub: string;
  accent: string;
}) {
  return (
    <Rise>
      <div className="mt-14 flex items-end gap-4">
        <span
          className={`font-display text-6xl font-extrabold leading-none ${accent} opacity-30`}
        >
          {n}
        </span>
        <div className="pb-1">
          <h2 className="font-display text-2xl font-extrabold tracking-tight text-fg">
            {title}
          </h2>
          <p className="text-sm text-muted">{sub}</p>
        </div>
      </div>
    </Rise>
  );
}

/* ── the page ────────────────────────────────────────────────────────── */

const VERDICTS: [number, string][] = [
  [85, "Suspiciously good. Do you work at the control centre?"],
  [60, "Better calibrated than most planning documents."],
  [40, "Respectable. The grid is genuinely counterintuitive."],
  [0, "The grid surprised you at every turn. It does that to everyone."],
];

export function FactsView() {
  const [scores, setScores] = useState<Record<string, number>>({});
  const onScore: ScoreFn = (key, acc) =>
    setScores((s) => (key in s ? s : { ...s, [key]: acc }));
  const answered = Object.keys(scores).length;
  const TOTAL = 6;
  const avg =
    answered > 0
      ? Math.round(
          Object.values(scores).reduce((a, b) => a + b, 0) / answered
        )
      : 0;

  return (
    <div className="px-4 py-12 sm:px-6">
      <div className="mx-auto max-w-[720px] pb-16">
        {/* intro */}
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber">
          Fun facts
        </p>
        <h1 className="mt-2 font-display text-3xl font-extrabold leading-tight tracking-tight text-fg sm:text-5xl">
          True things about
          <br />
          Pakistan&apos;s grid
        </h1>
        <p className="mt-4 max-w-[56ch] text-base leading-relaxed text-muted">
          Four acts, eighteen facts, six numbers for you to guess before
          they reveal. All real, all sourced. Your score waits at the
          bottom.
        </p>
        {answered > 0 && (
          <p className="sticky top-2 z-10 mt-4 inline-block rounded-full border border-line bg-panel/90 px-3 py-1 text-[11px] font-semibold tabular-nums text-muted backdrop-blur-sm">
            Guessed {answered}/{TOTAL} · running accuracy {avg}%
          </p>
        )}

        {/* ── ACT 1: THE SUN ── */}
        <ActHeader
          n="I"
          title="The sun"
          sub="A solar boom the grid mostly can't see"
          accent="text-cat-gold"
        />
        <GuessSlider
          id="imports"
          accent="bg-cat-gold"
          onScore={onScore}
          question="How many gigawatts of solar panels did Pakistan import in 2024?"
          min={0}
          max={25}
          step={0.5}
          unit="GW"
          answer={17}
          format={(v) => v.toFixed(1).replace(/\.0$/, "")}
          context="Twice the year before, and enough to make Pakistan the world's third-largest importer of solar panels. Most of them never told the grid they arrived."
          after={
            <div className="mt-3 space-y-2">
              {[
                { label: "2023 imports", w: 50, d: "half as much" },
                { label: "2024 imports", w: 100, d: "17 GW" },
              ].map((r) => (
                <div key={r.label}>
                  <div className="flex justify-between text-xs">
                    <span className="text-muted">{r.label}</span>
                    <span className="font-bold tabular-nums text-fg">
                      {r.d}
                    </span>
                  </div>
                  <div className="mt-0.5 h-3 rounded bg-line/25">
                    <div
                      className="h-3 rounded bg-cat-gold"
                      style={{ width: `${r.w}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          }
          source="Sourced: Ember import data, 2024; doubling vs 2023 as reported."
        />
        <CompareBars
          accent="bg-cat-gold"
          headline="The rooftops now rival the power stations"
          rows={[
            { label: "Utility-scale fleet", value: 41, display: "~41 GW" },
            {
              label: "Distributed solar (modelled)",
              value: 38,
              display: "~38 GW",
            },
          ]}
          colors={["bg-amber", "bg-cat-gold"]}
          context="Estimated distributed solar is closing in on the size of the entire utility fleet. Exactly one of the two shows up in the control room."
          source="Sourced estimate: distributed solar ~38 GW modelled; utility fleet ~41 GW."
        />
        <GuessChoice
          id="battery"
          accent="bg-cat-gold"
          onScore={onScore}
          question="How many solar homes have a battery?"
          options={["1 in 3", "1 in 10", "1 in 26", "1 in 50"]}
          answerIdx={2}
          context="About one solar home in twenty-six stores anything. The other twenty-five go dark at sunset, precisely when the grid could use the help."
          source="Sourced: distributed solar and storage estimates."
        />
        <StatCard
          accent="bg-cat-gold"
          value={220}
          unit="% in a year"
          headline="Battery imports took off anyway"
          context="Households worked out that solar alone doesn't cover the evening, and the import statistics show them fixing it themselves. The market diagnosed the grid's problem before the grid did."
          source="Sourced: import trade data."
        />
        <CompareBars
          accent="bg-cat-gold"
          headline="The forecast that shrinks"
          rows={[
            {
              label: "QESCO demand, FY2024-25",
              value: 1034,
              display: "1,034 MW",
            },
            {
              label: "QESCO forecast, FY2025-26",
              value: 660,
              display: "660 MW",
            },
          ]}
          colors={["bg-amber", "bg-cat-gold"]}
          context="Quetta's DISCO is the only one whose official forecast falls, by a third. Agricultural tube wells across Balochistan are converting to solar and taking their demand off the books."
          source="Measured: NTDC DISCO MTLF 2026-35, consolidated sheet."
        />

        {/* ── ACT 2: THE EVENING ── */}
        <ActHeader
          n="II"
          title="The evening"
          sub="Where the whole problem now lives"
          accent="text-amber"
        />
        <DayNight />
        <GuessSlider
          id="top50"
          accent="bg-amber"
          onScore={onScore}
          question="Of the year's 50 highest-demand hours, how many fell between 7pm and 1am?"
          min={0}
          max={50}
          unit="of 50"
          answer={47}
          context="Almost all of them. And in the top ten, solar's contribution was zero every single time. The grid's hardest hours are now, by construction, the hours solar cannot touch."
          source="Measured: NPCC hourly series, FY2024-25."
        />
        <GuessSlider
          id="degc"
          accent="bg-amber"
          onScore={onScore}
          question="One degree of extra heat adds how much national demand?"
          min={0}
          max={1000}
          step={10}
          unit="MW per °C"
          answer={377}
          context="Measured across ten years of demand and weather data, all hours. On a summer evening the response steepens to roughly three times that, which is why heatwaves hurt at night."
          source="Derived: NPCC demand vs demand-weighted REWDP temperature; evening segment from the slider model."
        />

        {/* ── ACT 3: THE WIRES ── */}
        <ActHeader
          n="III"
          title="The wires"
          sub="Underused, overloaded, occasionally both"
          accent="text-cat-teal"
        />
        <GuessSlider
          id="corridors"
          accent="bg-cat-teal"
          onScore={onScore}
          question="At the evening peak, how full is the busiest corridor between provinces?"
          min={0}
          max={100}
          unit="% of capacity"
          answer={24.7}
          format={(v) => v.toFixed(0)}
          context="No inter-provincial corridor runs above a quarter of its rated capacity at the peak. The wires have room. What they don't have is enough power to carry."
          source="Model: required transfers (zonal balance) vs measured PSS/E cut-set capacities."
        />
        <StatCard
          accent="bg-cat-teal"
          value={35}
          unit="% utilisation"
          headline="The flagship runs at a third of capacity"
          context="The Matiari to Lahore HVDC line is the biggest transmission investment in the country's history. It runs at about 35% utilisation and has logged over 300 commutation failures."
          source="Sourced: NTDC operational reporting."
        />
        <StatCard
          accent="bg-cat-teal"
          value={64}
          unit="%"
          headline="Two-thirds of the biggest transformers ran hot"
          context="64% of 500 kV transformers were overloaded at some point in FY25. New 500 kV grid stations added that year: none. The bottleneck is not always where the headlines look."
          source="Measured: NEPRA State of Industry Report 2025."
        />
        <StatCard
          accent="bg-cat-teal"
          value={482}
          unit="MW"
          headline="The giant lives with the minnow"
          context="Tarbela, the country's largest power station, sits in districts served by HAZECO, whose entire system peak is 482 MW. The dam can generate ten times what its host DISCO can sell."
          source="Model: plant-to-district assignment; measured MTLF DISCO peaks."
        />
        <StatCard
          accent="bg-cat-teal"
          value={300}
          unit="stations, roughly"
          headline="The grid is planning stations that don't exist yet"
          context="The official demand forecast carries about 300 grid stations with no demand today and nearly 6,000 MW between them by 2035. The future is on the books; the concrete is pending."
          source="Derived: NTDC MTLF per-station sheets, zero-base stations by FY2034-35."
        />

        {/* ── ACT 4: THE NUMBERS THAT DO NOT ADD UP ── */}
        <ActHeader
          n="IV"
          title="The numbers that do not add up"
          sub="Same country, same grid, different universes"
          accent="text-danger"
        />
        <GuessSlider
          id="losses"
          accent="bg-danger"
          onScore={onScore}
          question="In PESCO's territory, what share of delivered electricity is lost or never billed?"
          min={0}
          max={50}
          unit="%"
          answer={37.2}
          format={(v) => v.toFixed(0)}
          context="In Islamabad next door it's 8.6%. Four and a half times the loss rate, on the same grid, under the same regulator."
          after={
            <div className="mt-3 space-y-2">
              {[
                { label: "PESCO", w: 100, d: "37.2%" },
                { label: "IESCO", w: 23, d: "8.6%" },
              ].map((r) => (
                <div key={r.label}>
                  <div className="flex justify-between text-xs">
                    <span className="text-muted">{r.label}</span>
                    <span className="font-bold tabular-nums text-fg">
                      {r.d}
                    </span>
                  </div>
                  <div className="mt-0.5 h-3 rounded bg-line/25">
                    <div
                      className={`h-3 rounded ${
                        r.label === "PESCO" ? "bg-danger" : "bg-ok/70"
                      }`}
                      style={{ width: `${r.w}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          }
          source="Measured: NEPRA State of Industry Report 2025."
        />
        <CompareBars
          accent="bg-danger"
          headline="Selling less power to more people"
          rows={[
            { label: "Grid sales, FY22", value: 125, display: "125 TWh" },
            { label: "Grid sales, FY25", value: 111, display: "111 TWh" },
          ]}
          colors={["bg-amber", "bg-danger/70"]}
          context="Grid electricity sales fell 11% in three years while the population grew. The demand didn't vanish. It moved to rooftops and diesel generators."
          source="Sourced: NEPRA sales data, FY22 to FY25."
        />
        <StatCard
          accent="bg-danger"
          value={7498}
          unit="MW"
          headline="One district, a sixth of the country"
          context="Lahore district alone accounts for 7,498 MW of station peaks, about 17% of the national total across 160 districts. Load is even more concentrated than people are."
          source="Derived: this project's district demand layer, FY2024-25 station peaks."
        />
        <CompareBars
          accent="bg-danger"
          headline="Four minutes down, twenty hours up"
          rows={[
            {
              label: "Restoring the grid, Jan 2023",
              value: 1200,
              display: "20+ hours",
            },
            { label: "Losing the grid", value: 4, display: "~4 minutes" },
          ]}
          colors={["bg-amber", "bg-danger"]}
          context="The January 2023 blackout took about four minutes from first disturbance to nationwide black, and more than twenty hours to undo. The bars are to scale. That sliver is the collapse."
          source="Sourced: NEPRA inquiry report, 23 January 2023."
        />
        <StatCard
          accent="bg-danger"
          value={1}
          unit="second, roughly"
          headline="Faster than any dial"
          context="In the January 2021 event, grid frequency at Guddu went from 50 Hz to zero in under a second. Whatever the response plan was, it needed to have been written earlier."
          source="Sourced: NEPRA inquiry report, January 2021."
        />

        {/* ── score ── */}
        <ScoreSummary scores={scores} total={TOTAL} />
      </div>
    </div>
  );
}

function ScoreSummary({
  scores,
  total,
}: {
  scores: Record<string, number>;
  total: number;
}) {
  const [copied, setCopied] = useState(false);
  const answered = Object.keys(scores).length;
  const avg =
    answered > 0
      ? Math.round(
          Object.values(scores).reduce((a, b) => a + b, 0) / answered
        )
      : 0;
  const verdict =
    VERDICTS.find(([threshold]) => avg >= threshold)?.[1] ?? VERDICTS[3][1];

  const share = `I guessed Pakistan's grid numbers with ${avg}% accuracy (${answered}/${total} answered) on Wattlas. 47 of the year's 50 biggest demand hours come after dark.`;

  return (
    <Rise>
      <div className="mt-14 rounded-2xl border border-amber/40 bg-ink p-6 text-white shadow-panel">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-amber-light">
          Your result
        </p>
        {answered === 0 ? (
          <p className="mt-2 font-display text-xl font-extrabold">
            You scrolled straight past all six guesses. Bold. Scroll back
            up and commit to a number.
          </p>
        ) : (
          <>
            <div className="mt-2 flex flex-wrap items-baseline gap-x-3">
              <CountUp
                to={avg}
                className="font-display text-6xl font-extrabold tabular-nums text-amber-light"
              />
              <span className="text-xl font-bold text-amber-light">%</span>
              <span className="text-sm tabular-nums text-white/70">
                average accuracy · {answered} of {total} guessed
              </span>
            </div>
            <p className="mt-2 font-display text-lg font-bold">{verdict}</p>
            <button
              onClick={() => {
                navigator.clipboard?.writeText(share).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                });
              }}
              className="mt-4 flex items-center gap-2 rounded-full border border-amber-light/50 bg-amber-light/10 px-4 py-2 text-xs font-bold text-amber-light hover:bg-amber-light/20"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" /> Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" /> Copy your result
                </>
              )}
            </button>
          </>
        )}
        <p className="mt-5 text-[10px] leading-relaxed text-white/40">
          Figures marked measured come from NPCC, NEPRA or NTDC records in
          the project data; model figures from the zonal balance engine;
          sourced figures from the documents named on each card. Nothing
          here is estimated for effect.
        </p>
      </div>
    </Rise>
  );
}
