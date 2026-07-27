"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Battery,
  BatteryCharging,
  Building2,
  Check,
  Clock,
  Copy,
  Droplets,
  Flame,
  Home,
  MapPin,
  Moon,
  PowerOff,
  Sun,
  Thermometer,
  TowerControl,
  TrendingDown,
  TriangleAlert,
  Waves,
  Zap,
  type LucideIcon,
} from "lucide-react";

/* Fun facts about Pakistan's electricity, played as a quick guessing game.
   Plain language, lots of space, one idea per fact. Every number comes from
   the project's own data or a named report; nothing here is made up. */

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

function Rise({ children }: { children: ReactNode }) {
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

/* ── accents ─────────────────────────────────────────────────────────────
   One colour per level. Literal class strings so Tailwind keeps them. (In
   this codebase `amber` is coral and `cat.*` are a sunset spread — colour
   doesn't follow the token name; see tailwind.config.ts.) */

type AccentKey = "gold" | "amber" | "teal" | "danger";

const ACCENT: Record<
  AccentKey,
  { bar: string; text: string; softText: string }
> = {
  gold: { bar: "bg-cat-gold", text: "text-cat-gold", softText: "text-cat-gold/70" },
  amber: { bar: "bg-amber", text: "text-amber", softText: "text-amber/70" },
  teal: { bar: "bg-cat-teal", text: "text-cat-teal", softText: "text-cat-teal/70" },
  danger: { bar: "bg-danger", text: "text-danger", softText: "text-danger/70" },
};

/* Thin divider that opens up every fact row. */
const ROW = "border-t border-line/60 py-12 sm:py-14";

function Source({ children }: { children: ReactNode }) {
  return <p className="mt-4 text-xs text-faint">{children}</p>;
}

/* ── scoring ─────────────────────────────────────────────────────────── */

type ScoreFn = (key: string, accuracy: number) => void;

const ORDER = ["imports", "battery", "top50", "degc", "corridors", "losses"];
const TOTAL = 6;

/* ── the drag-to-place guess (the interactive spine) ─────────────────────
   Drop the marker on the line, lock it in, the true value snaps in. Accuracy
   is the same as before: lose two points per percent of the range you miss. */

function GuessLine({
  question,
  min,
  max,
  step = 1,
  unit,
  answer,
  reveal,
  source,
  accent,
  icon: Icon,
  onScore,
  id,
  format = (v: number) => v.toLocaleString(),
}: {
  question: string;
  min: number;
  max: number;
  step?: number;
  unit: string;
  answer: number;
  reveal: string;
  source: string;
  accent: AccentKey;
  icon: LucideIcon;
  onScore: ScoreFn;
  id: string;
  format?: (v: number) => string;
}) {
  const A = ACCENT[accent];
  const reduce = usePrefersReducedMotion();
  const trackRef = useRef<HTMLDivElement>(null);
  const [guess, setGuess] = useState((min + max) / 2);
  const [revealed, setRevealed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [burst, setBurst] = useState(false);

  const clampSnap = useCallback(
    (v: number) => {
      const stepped = Math.round((v - min) / step) * step + min;
      return Math.min(max, Math.max(min, stepped));
    },
    [min, max, step]
  );

  const valueFromClientX = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el) return (min + max) / 2;
      const rect = el.getBoundingClientRect();
      const t = (clientX - rect.left) / rect.width;
      return clampSnap(min + t * (max - min));
    },
    [clampSnap, min, max]
  );

  useEffect(() => {
    if (!dragging) return;
    const move = (e: PointerEvent) => setGuess(valueFromClientX(e.clientX));
    const up = () => setDragging(false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [dragging, valueFromClientX]);

  const onKey = (e: React.KeyboardEvent) => {
    if (revealed) return;
    const big = Math.max(step, (max - min) / 10);
    let next = guess;
    switch (e.key) {
      case "ArrowLeft":
      case "ArrowDown":
        next = guess - step;
        break;
      case "ArrowRight":
      case "ArrowUp":
        next = guess + step;
        break;
      case "PageDown":
        next = guess - big;
        break;
      case "PageUp":
        next = guess + big;
        break;
      case "Home":
        next = min;
        break;
      case "End":
        next = max;
        break;
      default:
        return;
    }
    e.preventDefault();
    setGuess(clampSnap(next));
  };

  const pct = (v: number) => ((v - min) / (max - min)) * 100;
  const off = Math.abs(guess - answer);
  const acc = Math.max(0, Math.round(100 - (off / (max - min)) * 200));

  const lockIn = () => {
    setRevealed(true);
    onScore(id, acc);
    if (!reduce) {
      setBurst(true);
      setTimeout(() => setBurst(false), 900);
    }
  };

  return (
    <Rise>
      <div className={ROW}>
        <div className="flex items-center gap-2">
          <Icon className={`h-5 w-5 ${A.text}`} strokeWidth={1.75} />
          <p
            className={`text-xs font-bold uppercase tracking-[0.18em] ${A.text}`}
          >
            Your guess
          </p>
        </div>
        <h3 className="mt-3 max-w-[30ch] font-display text-2xl font-bold leading-snug text-fg sm:text-3xl">
          {question}
        </h3>

        <div className="mt-6 max-w-[760px]">
          {/* value readout */}
          <div className="flex items-baseline gap-2">
            {!revealed ? (
              <span className="font-display text-5xl font-extrabold tabular-nums text-fg">
                {format(guess)}
              </span>
            ) : (
              <CountUp
                to={answer}
                decimals={Number.isInteger(answer) ? 0 : 1}
                className={`font-display text-6xl font-extrabold tabular-nums ${A.text}`}
              />
            )}
            <span
              className={`text-base font-semibold ${
                revealed ? A.text : "text-muted"
              }`}
            >
              {unit}
            </span>
          </div>

          {/* number line */}
          <div
            ref={trackRef}
            className="relative mt-6 h-10 touch-none select-none"
            onPointerDown={(e) => {
              if (revealed) return;
              setDragging(true);
              setGuess(valueFromClientX(e.clientX));
            }}
          >
            <div className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-line/50" />
            {!revealed && (
              <div
                className={`absolute left-0 top-1/2 h-2 -translate-y-1/2 rounded-full ${A.bar}`}
                style={{ width: `${pct(guess)}%` }}
              />
            )}
            {revealed && (
              <div
                className="absolute top-1/2 h-2 -translate-y-1/2 rounded-full bg-fg/25"
                style={{
                  left: `${Math.min(pct(guess), pct(answer))}%`,
                  width: `${Math.abs(pct(answer) - pct(guess))}%`,
                }}
              />
            )}
            {/* guess knob */}
            <div
              role="slider"
              tabIndex={revealed ? -1 : 0}
              aria-valuemin={min}
              aria-valuemax={max}
              aria-valuenow={guess}
              aria-valuetext={`${format(guess)} ${unit}`}
              aria-label={question}
              onKeyDown={onKey}
              onPointerDown={(e) => {
                if (revealed) return;
                e.stopPropagation();
                setDragging(true);
              }}
              className={`absolute top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 touch-none rounded-full border-2 border-base shadow-md transition-transform ${
                revealed ? "bg-fg/40" : `${A.bar} cursor-grab focus-visible:ring-2`
              } ${dragging ? "scale-110 cursor-grabbing" : ""}`}
              style={{ left: `${pct(guess)}%` }}
            />
            {/* truth knob */}
            {revealed && (
              <div
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${pct(answer)}%` }}
              >
                {burst && (
                  <span
                    className={`absolute left-1/2 top-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 animate-ping rounded-full ${A.bar} opacity-60`}
                  />
                )}
                <span
                  className={`relative grid h-8 w-8 place-items-center rounded-full ${A.bar} text-white shadow-lg`}
                >
                  <Check className="h-4 w-4" strokeWidth={3} />
                </span>
              </div>
            )}
          </div>
          <div className="mt-2 flex justify-between text-xs tabular-nums text-faint">
            <span>{format(min)}</span>
            <span>{format(max)}</span>
          </div>
        </div>

        {!revealed ? (
          <button
            onClick={lockIn}
            className={`mt-6 rounded-full px-6 py-2.5 text-sm font-bold text-white ${A.bar} transition-transform hover:scale-[1.03]`}
          >
            Lock it in
          </button>
        ) : (
          <div className="mt-5 max-w-[54ch]">
            <p className="text-sm font-semibold tabular-nums text-fg">
              You guessed {format(guess)}.{" "}
              {off < step ? "Exactly right!" : `You were ${acc}% close.`}
            </p>
            <p className="mt-2 text-lg leading-relaxed text-muted">{reveal}</p>
            <Source>{source}</Source>
          </div>
        )}
      </div>
    </Rise>
  );
}

/* ── the multiple-choice guess ───────────────────────────────────────── */

function GuessChoice({
  question,
  options,
  answerIdx,
  reveal,
  source,
  accent,
  icon: Icon,
  onScore,
  id,
}: {
  question: string;
  options: string[];
  answerIdx: number;
  reveal: string;
  source: string;
  accent: AccentKey;
  icon: LucideIcon;
  onScore: ScoreFn;
  id: string;
}) {
  const A = ACCENT[accent];
  const [picked, setPicked] = useState<number | null>(null);
  return (
    <Rise>
      <div className={ROW}>
        <div className="flex items-center gap-2">
          <Icon className={`h-5 w-5 ${A.text}`} strokeWidth={1.75} />
          <p
            className={`text-xs font-bold uppercase tracking-[0.18em] ${A.text}`}
          >
            Your guess
          </p>
        </div>
        <h3 className="mt-3 max-w-[30ch] font-display text-2xl font-bold leading-snug text-fg sm:text-3xl">
          {question}
        </h3>
        <div className="mt-6 flex max-w-[760px] flex-wrap gap-2.5">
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
                className={`rounded-full border-2 px-5 py-2.5 text-base font-bold transition-colors ${
                  done && isAnswer
                    ? `border-transparent ${A.bar} text-white`
                    : done && isPick
                    ? "border-danger/40 text-danger line-through"
                    : done
                    ? "border-line text-faint"
                    : "border-line text-fg hover:border-fg/40"
                }`}
              >
                {o}
              </button>
            );
          })}
        </div>
        {picked !== null && (
          <div className="mt-5 max-w-[54ch]">
            <p className="text-sm font-semibold text-fg">
              {picked === answerIdx ? "Correct! " : "Not quite. "}
            </p>
            <p className="mt-2 text-lg leading-relaxed text-muted">{reveal}</p>
            <Source>{source}</Source>
          </div>
        )}
      </div>
    </Rise>
  );
}

/* ── a plain number fact: big icon + number, short headline, one line ──── */

function Fact({
  value,
  decimals = 0,
  unit,
  headline,
  line,
  source,
  accent,
  icon: Icon,
  format,
}: {
  value: number;
  decimals?: number;
  unit: string;
  headline: string;
  line: string;
  source: string;
  accent: AccentKey;
  icon: LucideIcon;
  format?: (v: number) => string;
}) {
  const A = ACCENT[accent];
  return (
    <Rise>
      <div
        className={`${ROW} grid gap-x-10 gap-y-4 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] sm:items-start`}
      >
        <div>
          <Icon className={`h-9 w-9 ${A.text}`} strokeWidth={1.5} />
          <div className="mt-3 flex items-baseline gap-1.5">
            {format ? (
              <span
                className={`font-display text-5xl font-extrabold tabular-nums sm:text-6xl ${A.text}`}
              >
                {format(value)}
              </span>
            ) : (
              <CountUp
                to={value}
                decimals={decimals}
                className={`font-display text-5xl font-extrabold tabular-nums sm:text-6xl ${A.text}`}
              />
            )}
            <span className={`text-base font-bold ${A.softText}`}>{unit}</span>
          </div>
        </div>
        <div className="max-w-[52ch]">
          <h3 className="font-display text-xl font-bold leading-snug text-fg sm:text-2xl">
            {headline}
          </h3>
          <p className="mt-2 text-lg leading-relaxed text-muted">{line}</p>
          <Source>{source}</Source>
        </div>
      </div>
    </Rise>
  );
}

/* ── a comparison of two values, as two bars ─────────────────────────── */

function Compare({
  headline,
  rows,
  line,
  source,
  accent,
  icon: Icon,
}: {
  headline: string;
  rows: { label: string; value: number; display: string }[];
  line: string;
  source: string;
  accent: AccentKey;
  icon: LucideIcon;
}) {
  const A = ACCENT[accent];
  const reduce = usePrefersReducedMotion();
  const [ref, seen] = useInView<HTMLDivElement>();
  const max = Math.max(...rows.map((r) => r.value));
  return (
    <Rise>
      <div className={ROW}>
        <div className="flex items-start gap-3">
          <Icon className={`mt-1 h-8 w-8 shrink-0 ${A.text}`} strokeWidth={1.5} />
          <h3 className="max-w-[40ch] font-display text-xl font-bold leading-snug text-fg sm:text-2xl">
            {headline}
          </h3>
        </div>
        <div ref={ref} className="mt-6 max-w-[640px] space-y-4">
          {rows.map((r, i) => (
            <div key={r.label}>
              <div className="flex items-baseline justify-between text-sm">
                <span className="text-muted">{r.label}</span>
                <span className="font-bold tabular-nums text-fg">
                  {r.display}
                </span>
              </div>
              <div className="mt-1.5 h-3.5 rounded-full bg-line/25">
                <div
                  className={`h-3.5 rounded-full ${
                    i === rows.length - 1 ? A.bar : "bg-fg/25"
                  } ${reduce ? "" : "transition-all duration-700"}`}
                  style={{
                    width: seen || reduce ? `${(r.value / max) * 100}%` : "0%",
                    minWidth: 6,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
        <p className="mt-5 max-w-[52ch] text-lg leading-relaxed text-muted">
          {line}
        </p>
        <Source>{source}</Source>
      </div>
    </Rise>
  );
}

/* ── the day/night chart, drawn straight on the page (no box) ────────── */

function DayNight() {
  const reduce = usePrefersReducedMotion();
  const [ref, seen] = useInView<SVGSVGElement>(0.4);
  const [f, setF] = useState(0);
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

  const SHAPE = [0.7942, 0.817, 0.8475, 0.8831, 0.8888, 0.8829, 0.8633,
                 0.9071, 0.9343, 0.9463, 0.9722, 1.0];
  const W = 640;
  const H = 240;
  const n = Math.max(2, Math.ceil(f * SHAPE.length));
  const x = (i: number) => 24 + (i / (SHAPE.length - 1)) * (W - 48);
  const y = (v: number) => 30 + (1 - (v - 0.75) / 0.27) * (H - 90);
  const linePts = SHAPE.slice(0, n)
    .map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`)
    .join(" ");
  const areaPts =
    `${x(0).toFixed(1)},${(H - 36).toFixed(1)} ` +
    linePts +
    ` ${x(n - 1).toFixed(1)},${(H - 36).toFixed(1)}`;
  const sunT = Math.min(1, f / (7 / 11));
  const sunX = 24 + sunT * (W - 48) * (7 / 11);
  const sunY = 55 + sunT * sunT * 150;

  return (
    <Rise>
      <div className={ROW}>
        <div className="flex items-center gap-2">
          <Moon className="h-5 w-5 text-amber" strokeWidth={1.75} />
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber">
            The big picture
          </p>
        </div>
        <h3 className="mt-3 font-display text-2xl font-bold leading-snug text-fg sm:text-3xl">
          People use the most power at night
        </h3>

        <svg
          ref={ref}
          viewBox={`0 0 ${W} ${H}`}
          className="mt-6 w-full max-w-[760px]"
          preserveAspectRatio="xMidYMid meet"
        >
          {/* ground line */}
          <line
            x1={0}
            x2={W}
            y1={H - 36}
            y2={H - 36}
            stroke="currentColor"
            className="text-line"
          />
          {/* the sun, sinking */}
          {sunY < H - 30 && (
            <circle
              cx={sunX}
              cy={sunY}
              r={13}
              fill="currentColor"
              className="text-cat-gold"
              opacity={Math.max(0.3, 1 - sunT * 0.6)}
            />
          )}
          {/* demand area + line */}
          <polygon
            points={areaPts}
            fill="currentColor"
            className="text-amber"
            opacity={0.12}
          />
          <polyline
            points={linePts}
            fill="none"
            stroke="currentColor"
            className="text-amber"
            strokeWidth={3}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {/* labels */}
          <text
            x={24}
            y={H - 14}
            fontSize={12}
            fill="currentColor"
            className="text-faint fill-current"
          >
            noon
          </text>
          <text
            x={W - 24}
            y={H - 14}
            fontSize={12}
            textAnchor="end"
            fill="currentColor"
            className="text-faint fill-current"
          >
            11pm
          </text>
          {f >= 1 && (
            <text
              x={W - 24}
              y={26}
              fontSize={13}
              textAnchor="end"
              fontWeight={700}
              fill="currentColor"
              className="text-amber fill-current tabular-nums"
            >
              peak · 29,201 MW
            </text>
          )}
        </svg>

        <p className="mt-5 max-w-[54ch] text-lg leading-relaxed text-muted">
          This is Pakistan&apos;s busiest power day, 20 June 2025. The peak
          hits at 11 at night, long after the sun and all the solar panels
          have gone quiet.
        </p>
        <Source>Measured: NPCC hourly data, 2024-25 peak day.</Source>
      </div>
    </Rise>
  );
}

/* ── level header ────────────────────────────────────────────────────── */

function Level({
  n,
  title,
  sub,
  accent,
  icon: Icon,
}: {
  n: string;
  title: string;
  sub: string;
  accent: AccentKey;
  icon: LucideIcon;
}) {
  const A = ACCENT[accent];
  return (
    <Rise>
      <div className="flex items-center gap-5 pt-20 sm:pt-24">
        <Icon className={`h-14 w-14 shrink-0 opacity-80 sm:h-16 sm:w-16 ${A.text}`} strokeWidth={1.25} />
        <div>
          <p className={`text-sm font-bold uppercase tracking-[0.2em] ${A.text}`}>
            Level {n}
          </p>
          <h2 className="mt-1 font-display text-3xl font-extrabold tracking-tight text-fg sm:text-4xl">
            {title}
          </h2>
          <p className="mt-1 text-lg text-muted">{sub}</p>
        </div>
      </div>
    </Rise>
  );
}

/* ── scoreboard (hero + pinned HUD share it) ─────────────────────────── */

function Scoreboard({
  scores,
  tone,
}: {
  scores: Record<string, number>;
  tone: "dark" | "light";
}) {
  const answered = Object.keys(scores).length;
  const avg =
    answered > 0
      ? Math.round(Object.values(scores).reduce((a, b) => a + b, 0) / answered)
      : 0;
  const dark = tone === "dark";
  const pipOn = dark ? "bg-amber-light" : "bg-amber";
  const pipOff = dark ? "bg-white/20" : "bg-line";
  const strong = dark ? "text-white" : "text-fg";
  const soft = dark ? "text-white/60" : "text-muted";

  return (
    <div className="flex items-center gap-3">
      <div className="flex items-center gap-1.5" aria-hidden="true">
        {ORDER.map((id) => (
          <span
            key={id}
            className={`h-2.5 w-2.5 rounded-full transition-colors ${
              id in scores ? pipOn : pipOff
            }`}
          />
        ))}
      </div>
      <span className={`text-sm font-bold tabular-nums ${strong}`}>
        {answered}/{TOTAL}
      </span>
      <span className={`text-xs tabular-nums ${soft}`}>
        {answered > 0 ? `${avg}% close` : "not started"}
      </span>
    </div>
  );
}

/* ── hero illustration: sun, pylon, power line (theme-aware) ─────────── */

function HeroArt() {
  return (
    <svg
      viewBox="0 0 240 160"
      className="h-auto w-full max-w-[240px]"
      fill="none"
      aria-hidden="true"
    >
      {/* sun */}
      <circle cx={190} cy={48} r={22} fill="#F0B429" opacity={0.9} />
      {[...Array(8)].map((_, i) => {
        const a = (i / 8) * Math.PI * 2;
        return (
          <line
            key={i}
            x1={190 + Math.cos(a) * 28}
            y1={48 + Math.sin(a) * 28}
            x2={190 + Math.cos(a) * 34}
            y2={48 + Math.sin(a) * 34}
            stroke="#F0B429"
            strokeWidth={2.5}
            strokeLinecap="round"
            opacity={0.9}
          />
        );
      })}
      {/* ground */}
      <line x1={0} x2={240} y1={140} y2={140} stroke="#ffffff" strokeOpacity={0.25} />
      {/* transmission pylon */}
      <g stroke="#ffffff" strokeOpacity={0.85} strokeWidth={2.5} strokeLinecap="round">
        <line x1={54} y1={140} x2={64} y2={40} />
        <line x1={86} y1={140} x2={76} y2={40} />
        <line x1={50} y1={62} x2={90} y2={62} />
        <line x1={46} y1={86} x2={94} y2={86} />
        <line x1={58} y1={112} x2={82} y2={112} />
        <line x1={62} y1={40} x2={78} y2={40} />
      </g>
      {/* power lines sweeping to the sun side */}
      <path d="M50 62 C 110 78, 150 70, 210 78" stroke="#F0B429" strokeWidth={2} opacity={0.7} fill="none" />
      <path d="M90 62 C 130 82, 170 76, 214 84" stroke="#F0B429" strokeWidth={2} opacity={0.5} fill="none" />
    </svg>
  );
}

/* ── the page ────────────────────────────────────────────────────────── */

const VERDICTS: [number, string][] = [
  [85, "Amazing. You really know the grid."],
  [60, "Great job. You know your stuff."],
  [40, "Not bad. The grid is tricky."],
  [0, "The grid is full of surprises. Try again."],
];

export function FactsView() {
  const [scores, setScores] = useState<Record<string, number>>({});
  const onScore: ScoreFn = (key, acc) =>
    setScores((s) => (key in s ? s : { ...s, [key]: acc }));

  return (
    <div className="pb-24">
      {/* ── hero ── */}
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
        <div className="mx-auto flex max-w-[1200px] flex-col items-start gap-10 px-6 py-16 sm:px-8 lg:flex-row lg:items-center lg:justify-between lg:py-20">
          <div>
            <span className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-light">
              Fun facts · a guessing game
            </span>
            <h1 className="mt-3 max-w-[16ch] font-display text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl">
              How well do you know Pakistan&apos;s grid?
            </h1>
            <p className="mt-4 max-w-[46ch] text-lg leading-relaxed text-white/75">
              Guess six numbers about the country&apos;s electricity. Drag the
              slider, lock in your answer, and see how close you get.
              Everything here is real.
            </p>
            <div className="mt-6 inline-flex rounded-full border border-white/10 bg-white/5 px-4 py-2.5 backdrop-blur-sm">
              <Scoreboard scores={scores} tone="dark" />
            </div>
          </div>
          <div className="shrink-0">
            <HeroArt />
          </div>
        </div>
      </section>

      {/* ── pinned score ── */}
      <div className="sticky top-[68px] z-30 pt-3 sm:top-[76px]">
        <div className="mx-auto max-w-[1200px] px-6 sm:px-8">
          <div className="inline-flex items-center rounded-full border border-line bg-panel/85 px-4 py-2 shadow-panel backdrop-blur-md">
            <Scoreboard scores={scores} tone="light" />
          </div>
        </div>
      </div>

      {/* ── the facts ── */}
      <div className="mx-auto max-w-[1200px] px-6 sm:px-8">
        {/* LEVEL I */}
        <Level
          n="I"
          title="The Sun"
          sub="Solar power is booming in Pakistan."
          accent="gold"
          icon={Sun}
        />
        <div className="mt-6">
          <GuessLine
            id="imports"
            accent="gold"
            icon={Sun}
            onScore={onScore}
            question="How much solar power did Pakistan buy in 2024?"
            min={0}
            max={25}
            step={0.5}
            unit="GW"
            answer={17}
            format={(v) => v.toFixed(1).replace(/\.0$/, "")}
            reveal="That's twice as much as the year before. Only two countries bought more."
            source="Source: Ember, 2024 solar imports."
          />
          <Fact
            accent="gold"
            icon={Home}
            value={38}
            unit="GW"
            headline="Rooftop solar is almost as big as all the power stations"
            line="But the grid can only see the big power stations, not the rooftops."
            source="Estimate: about 38 GW of rooftop solar vs 41 GW of big stations."
          />
          <GuessChoice
            id="battery"
            accent="gold"
            icon={Battery}
            onScore={onScore}
            question="How many solar homes have a battery?"
            options={["1 in 3", "1 in 10", "1 in 26", "1 in 50"]}
            answerIdx={2}
            reveal="Most solar homes can't store power, so they go dark after sunset."
            source="Source: solar and battery estimates."
          />
          <Fact
            accent="gold"
            icon={BatteryCharging}
            value={220}
            unit="% in a year"
            headline="Battery buying jumped in one year"
            line="People are adding their own batteries to get through the evening."
            source="Source: battery import data."
          />
          <Compare
            accent="gold"
            icon={TrendingDown}
            headline="One region will use less power next year"
            rows={[
              { label: "Quetta area now", value: 1034, display: "1,034 MW" },
              { label: "Quetta area next year", value: 660, display: "660 MW" },
            ]}
            line="Farmers there are switching to solar, so they need less from the grid."
            source="Measured: NTDC demand forecast, 2026-35."
          />
        </div>

        {/* LEVEL II */}
        <Level
          n="II"
          title="The Evening"
          sub="The grid struggles the most at night."
          accent="amber"
          icon={Moon}
        />
        <div className="mt-6">
          <DayNight />
          <GuessLine
            id="top50"
            accent="amber"
            icon={Moon}
            onScore={onScore}
            question="Of the year's 50 busiest hours, how many were between 7pm and 1am?"
            min={0}
            max={50}
            unit="of 50"
            answer={47}
            reveal="Almost all of them. Solar can't help after dark."
            source="Measured: NPCC hourly data, 2024-25."
          />
          <GuessLine
            id="degc"
            accent="amber"
            icon={Thermometer}
            onScore={onScore}
            question="When it gets 1°C hotter, how much more power does the country use?"
            min={0}
            max={1000}
            step={10}
            unit="MW"
            answer={377}
            reveal="That's a whole small power plant's worth, just from the heat."
            source="Derived: NPCC demand vs temperature data."
          />
        </div>

        {/* LEVEL III */}
        <Level
          n="III"
          title="The Wires"
          sub="The power lines have their own problems."
          accent="teal"
          icon={TowerControl}
        />
        <div className="mt-6">
          <GuessLine
            id="corridors"
            accent="teal"
            icon={Zap}
            onScore={onScore}
            question="At the evening peak, how full is the busiest power line between provinces?"
            min={0}
            max={100}
            unit="% full"
            answer={24.7}
            format={(v) => v.toFixed(0)}
            reveal="The lines are mostly empty. The real problem is making enough power, not moving it."
            source="Model: required transfers vs measured line limits."
          />
          <Fact
            accent="teal"
            icon={Zap}
            value={35}
            unit="% used"
            headline="The biggest power line is barely used"
            line="Pakistan's newest, largest line runs at about a third of what it can carry."
            source="Source: NTDC operational reports."
          />
          <Fact
            accent="teal"
            icon={Flame}
            value={64}
            unit="%"
            headline="Most of the biggest transformers overheated"
            line="Two out of three of the largest transformers got overloaded last year."
            source="Measured: NEPRA industry report, 2025."
          />
          <Fact
            accent="teal"
            icon={Waves}
            value={482}
            unit="MW"
            headline="A giant dam sits in a tiny area"
            line="Tarbela Dam can make ten times more power than its local area can use."
            source="Model: plant-to-area match; measured area peaks."
          />
          <Fact
            accent="teal"
            icon={Building2}
            value={300}
            unit="stations"
            headline="Planning for stations that don't exist yet"
            line="About 300 future power stations are on the plan, with no power today."
            source="Derived: NTDC forecast, stations by 2035."
          />
        </div>

        {/* LEVEL IV */}
        <Level
          n="IV"
          title="The Problems"
          sub="Where power and money go missing."
          accent="danger"
          icon={TriangleAlert}
        />
        <div className="mt-6">
          <GuessLine
            id="losses"
            accent="danger"
            icon={Droplets}
            onScore={onScore}
            question="In the Peshawar area, how much electricity is lost or never paid for?"
            min={0}
            max={50}
            unit="%"
            answer={37.2}
            format={(v) => v.toFixed(0)}
            reveal="Next door in Islamabad, it's only about 9%. Same country, very different."
            source="Measured: NEPRA industry report, 2025."
          />
          <Compare
            accent="danger"
            icon={TrendingDown}
            headline="The grid sells less power than before"
            rows={[
              { label: "Grid sales, 2022", value: 125, display: "125 TWh" },
              { label: "Grid sales, 2025", value: 111, display: "111 TWh" },
            ]}
            line="Even as the population grew. People moved to rooftop solar and generators."
            source="Source: NEPRA sales data, 2022 to 2025."
          />
          <Fact
            accent="danger"
            icon={MapPin}
            value={7498}
            unit="MW"
            headline="One city uses a sixth of the country's power"
            line="Lahore alone uses about 17% of all the power, out of 160 districts."
            source="Derived: district demand, 2024-25 peaks."
          />
          <Compare
            accent="danger"
            icon={Clock}
            headline="4 minutes to break, 20 hours to fix"
            rows={[
              { label: "Bringing the grid back", value: 1200, display: "20+ hours" },
              { label: "The grid going dark", value: 4, display: "~4 minutes" },
            ]}
            line="In the 2023 blackout, the whole country went dark in minutes and came back over a day."
            source="Source: NEPRA report, Jan 2023 blackout."
          />
          <Fact
            accent="danger"
            icon={PowerOff}
            value={1}
            unit="second"
            headline="The grid can fail in one second"
            line="In the 2021 blackout, power at Guddu dropped from full to zero in under a second."
            source="Source: NEPRA report, Jan 2021 blackout."
          />
        </div>

        {/* ── result ── */}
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
      ? Math.round(Object.values(scores).reduce((a, b) => a + b, 0) / answered)
      : 0;
  const verdict =
    VERDICTS.find(([threshold]) => avg >= threshold)?.[1] ?? VERDICTS[3][1];

  const share = `I guessed Pakistan's grid numbers and got within ${avg}% on average (${answered}/${total}) on Wattlas.`;

  return (
    <Rise>
      <div className="mt-20 border-t border-line/60 pt-12">
        <p className={`text-sm font-bold uppercase tracking-[0.2em] text-amber`}>
          Your result
        </p>
        {answered === 0 ? (
          <p className="mt-3 max-w-[40ch] font-display text-2xl font-bold text-fg">
            You haven&apos;t made a guess yet. Scroll up and try one.
          </p>
        ) : (
          <>
            <div className="mt-3 flex flex-wrap items-baseline gap-x-3">
              <CountUp
                to={avg}
                className="font-display text-6xl font-extrabold tabular-nums text-amber sm:text-7xl"
              />
              <span className="text-2xl font-bold text-amber">%</span>
              <span className="text-base tabular-nums text-muted">
                close, on average · {answered} of {total} guessed
              </span>
            </div>
            <p className="mt-3 font-display text-xl font-bold text-fg">
              {verdict}
            </p>
            <button
              onClick={() => {
                navigator.clipboard?.writeText(share).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                });
              }}
              className="mt-5 flex items-center gap-2 rounded-full bg-amber px-5 py-2.5 text-sm font-bold text-white transition-transform hover:scale-[1.03]"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4" /> Copied
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" /> Copy your result
                </>
              )}
            </button>
          </>
        )}
        <p className="mt-8 max-w-[60ch] text-xs leading-relaxed text-faint">
          All numbers come from Pakistan&apos;s grid data and official reports
          (NPCC, NEPRA and NTDC). Nothing here is made up.
        </p>
      </div>
    </Rise>
  );
}
