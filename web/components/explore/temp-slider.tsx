"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Thermometer, RotateCcw } from "lucide-react";
import { InfoTip } from "./info-tip";

/* Temperature slider — reads the saved, validated sweep curve
   (public/data/slider_sweep.json, exported from models/slider_sweep.csv).
   Pure frontend: demand + bands come from the curve by interpolation; the
   model is never called live and nothing is recomputed here.

   Honesty cues (required): the fan band is DELTA uncertainty — zero at the
   measured 33 °C anchor, growing with distance; past 33 °C the curve is the
   measured-average linear +377 MW/°C, drawn dashed and badged
   "extrapolated". National response only — no per-province heat response. */

type SweepPoint = {
  t: number;
  mw: number;
  fan: number;
  lo_abs: number;
  hi_abs: number;
  mode: "modelled" | "linear-377";
};

type SweepData = {
  label: string;
  base_mw: number;
  base_label: string;
  ref_temp_c: number;
  handoff_c: number;
  slope_mwpc: number;
  temp_scale: string;
  national_note: string;
  points: SweepPoint[];
};

const T_MIN = 20;
const T_MAX = 48;

/* Linear interpolation on the 1 °C sweep grid */
function interp(points: SweepPoint[], t: number) {
  const clamped = Math.min(T_MAX, Math.max(T_MIN, t));
  const i = Math.min(
    points.length - 2,
    Math.max(0, Math.floor(clamped - points[0].t))
  );
  const a = points[i];
  const b = points[i + 1];
  const f = (clamped - a.t) / (b.t - a.t);
  return {
    mw: a.mw + f * (b.mw - a.mw),
    fan: a.fan + f * (b.fan - a.fan),
  };
}

/* Cool→neutral→ember colour for the delta, warmer as hotter */
function hexLerp(h1: string, h2: string, f: number) {
  const c = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  const mix = (i: number) =>
    Math.round(c(h1, i) + (c(h2, i) - c(h1, i)) * f);
  return `rgb(${mix(1)}, ${mix(3)}, ${mix(5)})`;
}
function deltaColor(t: number, ref: number) {
  const f = Math.min(1, Math.abs(t - ref) / 9);
  return t < ref
    ? hexLerp("#8B95A7", "#2E90FA", f)   // cooler → flow blue
    : hexLerp("#8B95A7", "#F04438", f);  // hotter → ember red
}

export function TempSlider({
  peakAvailMw,
  frameless = false,
}: {
  peakAvailMw: number | null;
  /** Render without the outer panel chrome (when hosted inside another panel) */
  frameless?: boolean;
}) {
  const [data, setData] = useState<SweepData | null>(null);
  const [temp, setTemp] = useState(33.0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [chartW, setChartW] = useState(620);

  useEffect(() => {
    fetch("/data/slider_sweep.json")
      .then((r) => r.json())
      .then(setData)
      .catch(() => setData(null));
  }, []);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((e) => {
      const w = e[0]?.contentRect?.width;
      if (w) setChartW(Math.max(300, w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [data]);

  const ref = data?.ref_temp_c ?? 33;
  const cur = useMemo(
    () => (data ? interp(data.points, temp) : { mw: 0, fan: 0 }),
    [data, temp]
  );
  const extrapolated = temp > ref + 1e-9;
  const delta = data ? cur.mw - data.base_mw : 0;
  const gap = peakAvailMw != null ? peakAvailMw - cur.mw : null;
  const dColor = deltaColor(temp, ref);

  /* ── chart geometry (px coords; width tracks the container) ─────────── */
  const H = 216;
  const PAD_X = 10;                 // = half the 20px thumb → x-scales align
  const TOP = 30;
  const BOT = 32;
  const chart = useMemo(() => {
    if (!data) return null;
    const pts = data.points;
    const x = (t: number) =>
      PAD_X + ((t - T_MIN) / (T_MAX - T_MIN)) * (chartW - 2 * PAD_X);
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of pts) {
      lo = Math.min(lo, p.mw - p.fan);
      hi = Math.max(hi, p.mw + p.fan);
    }
    const span = hi - lo;
    lo -= span * 0.04;
    hi += span * 0.05;
    const y = (v: number) =>
      TOP + (1 - (v - lo) / (hi - lo)) * (H - TOP - BOT);

    const seg = (sel: (p: SweepPoint) => boolean) => pts.filter(sel);
    const line = (ps: SweepPoint[]) =>
      ps.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.mw).toFixed(1)}`).join("");
    const fanPath = (ps: SweepPoint[]) =>
      ps.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.mw + p.fan).toFixed(1)}`).join("") +
      [...ps].reverse().map((p) => `L${x(p.t).toFixed(1)},${y(p.mw - p.fan).toFixed(1)}`).join("") +
      "Z";

    const mod = seg((p) => p.t <= ref);
    const ext = seg((p) => p.t >= ref);
    const grid = [18000, 24000, 30000, 36000].filter((v) => v > lo && v < hi);
    return { x, y, lo, hi, mod, ext, line, fanPath, grid };
  }, [data, chartW, ref]);

  const shell = frameless ? "p-5" : "panel p-5";

  if (!data || !chart) {
    return (
      <section className={shell}>
        <p className="text-sm text-faint">Loading temperature curve…</p>
      </section>
    );
  }

  const fmt = (v: number) => Math.round(v).toLocaleString();
  const { x, y } = chart;

  return (
    <section className={shell} aria-label={data.label}>
      {/* ── header ─────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-fg">
          <Thermometer className="h-4 w-4 text-amber" strokeWidth={1.75} />
          {data.label}
          <InfoTip
            text={`What-if: how hot the evening is vs national demand at 23:00. Holds a June weekday-evening frame fixed (no sun, typical humidity) and moves only temperature — on the demand-weighted 6-city scale, not one city's thermometer. Base ${fmt(
              data.base_mw
            )} MW is the measured FY25 record peak.`}
          />
        </h2>
        <div className="flex items-center gap-2">
          {temp !== ref && (
            <button
              onClick={() => setTemp(ref)}
              className="flex items-center gap-1 rounded-md border border-line px-2 py-0.5 text-[11px] font-semibold text-muted transition-colors hover:bg-elevated hover:text-fg"
              title="Back to the measured 33 °C base"
            >
              <RotateCcw className="h-3 w-3" />
              33 °C base
            </button>
          )}
          {extrapolated ? (
            <span className="pill border-warn/30 bg-warn/10 text-warn">
              extrapolated · linear {data.slope_mwpc.toFixed(0)} MW/°C
            </span>
          ) : (
            <span className="pill border-ok/25 bg-ok/10 text-ok">
              modelled from data
            </span>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-6 lg:grid-cols-[280px_1fr]">
        {/* ── readout ────────────────────────────────────────────────────── */}
        <div>
          <div className="flex items-baseline gap-2">
            <span
              className="font-display text-3xl font-bold tabular-nums"
              style={{ color: dColor }}
            >
              {temp.toFixed(1)}°
            </span>
            <span className="text-xs text-faint">demand-weighted °C</span>
          </div>

          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="font-display text-4xl font-bold tabular-nums tracking-tight text-fg">
              {fmt(cur.mw)}
            </span>
            <span className="text-sm font-semibold text-amber">MW</span>
          </div>
          <p className="mt-0.5 text-xs text-muted">national demand at 23:00</p>

          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex items-center justify-between gap-2 border-b border-line/60 pb-2">
              <dt className="text-faint">vs record peak</dt>
              <dd
                className="tabular-nums font-semibold"
                style={{ color: Math.abs(delta) < 25 ? undefined : dColor }}
              >
                {delta >= 0 ? "+" : "−"}
                {fmt(Math.abs(delta))} MW
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2 border-b border-line/60 pb-2">
              <dt className="flex items-center gap-1 text-faint">
                80% band
                <InfoTip text="Additional uncertainty vs the measured base — zero at 33 °C (we know that hour exactly) and fanning out as you move away. Calibrated on held-out data; widens further past 33 °C where the curve is extrapolation." />
              </dt>
              <dd className="tabular-nums text-fg">
                ±{fmt(cur.fan)} MW
              </dd>
            </div>
            {gap != null && (
              <div className="flex items-center justify-between gap-2 border-b border-line/60 pb-2">
                <dt className="flex items-center gap-1 text-faint">
                  supply gap
                  <InfoTip
                    text={`National only: supply held at the engine's evening-peak availability (${fmt(
                      peakAvailMw!
                    )} MW, derived) while demand moves with temperature. ${data.national_note}`}
                  />
                </dt>
                <dd
                  className={`tabular-nums font-semibold ${
                    gap < 0 ? "text-danger" : "text-ok"
                  }`}
                >
                  {gap >= 0 ? "+" : "−"}
                  {fmt(Math.abs(gap))} MW
                </dd>
              </div>
            )}
          </dl>

          <p className="mt-3 text-[11px] leading-relaxed text-faint">
            Base {fmt(data.base_mw)} MW is measured (NPCC, 20-Jun-2025 23:00).
            Curve is modelled from data up to {ref} °C; hotter evenings have
            never been observed, so beyond that it climbs at the measured
            national average +{data.slope_mwpc.toFixed(0)} MW/°C with widening
            uncertainty. National response only — province shading is not
            temperature-adjusted.
          </p>
        </div>

        {/* ── curve + slider ─────────────────────────────────────────────── */}
        <div ref={wrapRef} className="min-w-0">
          <svg
            width={chartW}
            height={H}
            role="img"
            aria-label={`Demand versus temperature curve, ${T_MIN} to ${T_MAX} degrees. Solid modelled to ${ref} degrees, dashed linear extrapolation beyond.`}
            className="block"
          >
            {/* gridlines */}
            {chart.grid.map((v) => (
              <g key={v}>
                <line
                  x1={PAD_X}
                  x2={chartW - PAD_X}
                  y1={y(v)}
                  y2={y(v)}
                  stroke="rgb(var(--line) / 0.55)"
                  strokeDasharray="2 4"
                />
                <text
                  x={PAD_X + 2}
                  y={y(v) - 3}
                  fontSize={9.5}
                  fill="rgb(var(--faint))"
                  className="tabular-nums"
                >
                  {v / 1000}k MW
                </text>
              </g>
            ))}

            {/* regime captions */}
            <text
              x={(x(T_MIN) + x(ref)) / 2}
              y={13}
              textAnchor="middle"
              fontSize={9}
              letterSpacing="0.12em"
              fill="rgb(var(--faint))"
            >
              MODELLED (DATA)
            </text>
            <text
              x={(x(ref) + x(T_MAX)) / 2}
              y={13}
              textAnchor="middle"
              fontSize={9}
              letterSpacing="0.12em"
              fill="#F79009"
              opacity={0.85}
            >
              LINEAR +{data.slope_mwpc.toFixed(0)} MW/°C
            </text>

            {/* fan bands — pinch to zero at the measured anchor */}
            <path d={chart.fanPath(chart.mod)} fill="rgb(var(--amber) / 0.13)" />
            <path d={chart.fanPath(chart.ext)} fill="rgba(247,144,9,0.12)" />

            {/* median curve: solid modelled, dashed extrapolated */}
            <path
              d={chart.line(chart.mod)}
              fill="none"
              stroke="rgb(var(--amber))"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <path
              d={chart.line(chart.ext)}
              fill="none"
              stroke="#F79009"
              strokeWidth={2}
              strokeDasharray="6 5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            {/* measured anchor */}
            <line
              x1={x(ref)}
              x2={x(ref)}
              y1={TOP - 6}
              y2={H - BOT}
              stroke="rgb(var(--faint) / 0.5)"
              strokeDasharray="3 3"
            />
            <rect
              x={x(ref) - 3.2}
              y={y(data.base_mw) - 3.2}
              width={6.4}
              height={6.4}
              transform={`rotate(45 ${x(ref)} ${y(data.base_mw)})`}
              fill="rgb(var(--fg))"
            />
            <text
              x={x(ref) + 5}
              y={y(data.base_mw) + 14}
              fontSize={9.5}
              fill="rgb(var(--faint))"
            >
              measured base
            </text>

            {/* current position */}
            <line
              x1={x(temp)}
              x2={x(temp)}
              y1={TOP - 2}
              y2={H - BOT}
              stroke={dColor}
              strokeWidth={1.25}
              opacity={0.65}
            />
            <circle
              cx={x(temp)}
              cy={y(cur.mw)}
              r={5}
              fill={dColor}
              stroke="rgb(var(--panel))"
              strokeWidth={2}
            />

            {/* x ticks */}
            {[20, 25, 30, 35, 40, 45, 48].map((t) => (
              <text
                key={t}
                x={x(t)}
                y={H - 14}
                textAnchor="middle"
                fontSize={9.5}
                fill="rgb(var(--faint))"
                className="tabular-nums"
              >
                {t}°
              </text>
            ))}
            <text
              x={x(ref)}
              y={H - 2}
              textAnchor="middle"
              fontSize={9}
              fontWeight={600}
              fill="rgb(var(--amber))"
            >
              base
            </text>
          </svg>

          <input
            type="range"
            min={T_MIN}
            max={T_MAX}
            step={0.1}
            value={temp}
            onChange={(e) => setTemp(parseFloat(e.target.value))}
            aria-label="Evening temperature (demand-weighted)"
            aria-valuetext={`${temp.toFixed(1)} degrees, ${fmt(cur.mw)} megawatts, ${
              extrapolated ? "extrapolated" : "modelled"
            }`}
            className="wx-temp-range mt-1 block w-full"
          />

          <style jsx global>{`
            .wx-temp-range {
              -webkit-appearance: none;
              appearance: none;
              height: 28px;
              background: transparent;
              cursor: pointer;
            }
            .wx-temp-range::-webkit-slider-runnable-track {
              height: 6px;
              border-radius: 9999px;
              background: linear-gradient(
                90deg,
                rgba(46, 144, 250, 0.55) 0%,
                rgba(139, 149, 167, 0.45) 40%,
                rgb(var(--amber)) 46.4%,
                rgba(247, 144, 9, 0.75) 65%,
                rgba(240, 68, 56, 0.85) 100%
              );
            }
            .wx-temp-range::-moz-range-track {
              height: 6px;
              border-radius: 9999px;
              background: linear-gradient(
                90deg,
                rgba(46, 144, 250, 0.55) 0%,
                rgba(139, 149, 167, 0.45) 40%,
                rgb(var(--amber)) 46.4%,
                rgba(247, 144, 9, 0.75) 65%,
                rgba(240, 68, 56, 0.85) 100%
              );
            }
            .wx-temp-range::-webkit-slider-thumb {
              -webkit-appearance: none;
              appearance: none;
              margin-top: -7px;
              height: 20px;
              width: 20px;
              border-radius: 9999px;
              background: rgb(var(--panel));
              border: 2.5px solid rgb(var(--amber));
              box-shadow: 0 1px 6px rgba(0, 0, 0, 0.25);
              transition: transform 120ms ease;
            }
            .wx-temp-range::-moz-range-thumb {
              height: 20px;
              width: 20px;
              border-radius: 9999px;
              background: rgb(var(--panel));
              border: 2.5px solid rgb(var(--amber));
              box-shadow: 0 1px 6px rgba(0, 0, 0, 0.25);
              transition: transform 120ms ease;
            }
            .wx-temp-range:active::-webkit-slider-thumb {
              transform: scale(1.15);
            }
            .wx-temp-range:active::-moz-range-thumb {
              transform: scale(1.15);
            }
            @media (prefers-reduced-motion: reduce) {
              .wx-temp-range::-webkit-slider-thumb,
              .wx-temp-range::-moz-range-thumb {
                transition: none;
              }
            }
          `}</style>
        </div>
      </div>
    </section>
  );
}
