"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";

/* Forecast view — the trained quantile demand forecaster demonstrated on
   its held-out test window (Sep–Nov 2024): forecast vs actual with the
   conformal band, spike-hour headline, and feature importances. An
   analytical forecaster evaluated on historical data — the demand series
   ends Jun-2025; nothing here is live. */

interface ForecastEval {
  label: string;
  target: string;
  test_window: [string, string];
  n_hours: number;
  metrics: {
    mape_pct: number;
    rmse_mw: number;
    coverage_80: number;
    band_target: string;
    mean_band_mw: number;
  };
  drift?: { note: string | null };
  top50: {
    mape_pct: number;
    bias_mw: number;
    coverage: number;
    range_mw: [number, number];
    note: string;
  };
  importances: [string, number][];
  importance_note: string;
  series: [string, number, number, number, number, number][];
}

const FEATURE_LABELS: Record<string, string> = {
  lag_24_mw: "Demand 24 h earlier",
  temp_national_c: "Temperature (national)",
  lag_48_mw: "Demand 48 h earlier",
  roll24_lag24_mw: "24 h average (lagged)",
  hour: "Hour of day",
  solar_rad_national_wm2: "Solar radiation",
  lag_168_mw: "Demand 1 week earlier",
  dow: "Day of week",
  humidity_national_pct: "Humidity",
  month: "Month",
};

const WINDOWS = ["All", "Sep", "Oct", "Nov"] as const;

export function ForecastView() {
  const [data, setData] = useState<ForecastEval | null>(null);
  const [error, setError] = useState(false);
  const [win, setWin] = useState<(typeof WINDOWS)[number]>("Sep");

  useEffect(() => {
    fetch("/data/forecast_eval.json")
      .then((r) => r.json())
      .then(setData)
      .catch(() => setError(true));
  }, []);

  const view = useMemo(() => {
    if (!data) return [];
    if (win === "All") return data.series;
    const m = { Sep: "-09-", Oct: "-10-", Nov: "-11-" }[win];
    return data.series.filter((r) => r[0].includes(m));
  }, [data, win]);

  if (error)
    return (
      <div className="grid h-full place-items-center text-sm text-muted">
        Forecast evaluation data failed to load.
      </div>
    );
  if (!data)
    return (
      <div className="grid h-full place-items-center">
        <span className="flex items-center gap-2 text-sm text-muted">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading forecast evaluation…
        </span>
      </div>
    );

  const maxImp = data.importances[0][1];

  return (
    <div className="h-full overflow-y-auto px-4 py-4 sm:px-6">
      <div className="mx-auto max-w-[980px]">
        <h2 className="font-display text-lg font-semibold text-fg">
          Demand forecaster · held-out test period
        </h2>
        <p className="mt-1 max-w-[70ch] text-xs leading-relaxed text-muted">
          A gradient-boosted quantile model forecasts national hourly
          demand from weather, calendar and recent-demand features. Below
          is its performance on three months it never saw in training
          (Sep–Nov 2024), with the 80% conformal uncertainty band.
          Historical demonstration — the demand series ends Jun-2025.
        </p>

        {/* headline metrics */}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Metric
            value={`${data.top50.mape_pct}%`}
            label="Error on the 50 highest-demand hours"
            note="the spike hours that matter"
            highlight
          />
          <Metric
            value={`${data.metrics.mape_pct}%`}
            label="Average error (MAPE)"
            note="all 2,184 test hours"
          />
          <Metric
            value={`${(data.metrics.coverage_80 * 100).toFixed(1)}%`}
            label="Band coverage"
            note="target 80% — honest check"
          />
          <Metric
            value={`${Math.round(data.metrics.rmse_mw).toLocaleString()} MW`}
            label="RMSE"
            note={`band ±${Math.round(
              data.metrics.mean_band_mw / 2
            ).toLocaleString()} MW avg`}
          />
        </div>

        {/* chart */}
        <div className="mt-4 rounded-lg border border-line bg-panel/60 p-3">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-faint">
              Forecast vs actual · national demand MW
            </p>
            <div className="flex gap-0.5 rounded-md border border-line p-0.5">
              {WINDOWS.map((w) => (
                <button
                  key={w}
                  onClick={() => setWin(w)}
                  className={`rounded px-2 py-0.5 text-[11px] ${
                    win === w
                      ? "bg-amber/15 font-semibold text-amber"
                      : "text-muted hover:text-fg"
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>
          </div>
          <Chart rows={view} />
          <div className="mt-2 flex flex-wrap items-center gap-4 text-[10px] text-faint">
            <span className="flex items-center gap-1.5">
              <span className="h-[2px] w-5 bg-[#57534E]" /> actual (measured)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-[2px] w-5 bg-[#D25920]" /> forecast (median)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-5 rounded-sm bg-[#D25920]/15" /> 80%
              conformal band
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#B23A2E]" /> top-50
              demand hour
            </span>
          </div>
          <p className="mt-1.5 text-[10px] leading-snug text-faint">
            On the 50 highest-demand hours (
            {data.top50.range_mw[0].toLocaleString()}–
            {data.top50.range_mw[1].toLocaleString()} MW, all September) the
            model is {data.top50.mape_pct}% off on average with{" "}
            {Math.round(data.top50.coverage * 100)}% band coverage — spike
            behaviour, not just the easy middle of the distribution.
          </p>
        </div>

        {/* importances */}
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-line bg-panel/60 p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-faint">
              What drives the forecast
            </p>
            <ul className="mt-2 space-y-1.5">
              {data.importances.map(([f, share]) => (
                <li key={f} className="text-[11px] tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-fg">
                      {FEATURE_LABELS[f] ?? f}
                    </span>
                    <span className="text-muted">{share}%</span>
                  </div>
                  <div className="mt-0.5 h-1 rounded bg-line/50">
                    <div
                      className="h-1 rounded bg-[#D25920]"
                      style={{ width: `${(share / maxImp) * 100}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[10px] leading-snug text-faint">
              {data.importance_note}
            </p>
          </div>
          <div className="rounded-lg border border-line bg-panel/60 p-3 text-[11px] leading-relaxed text-muted">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-faint">
              How to read this
            </p>
            <p className="mt-2">
              Yesterday&apos;s demand at the same hour carries about half
              the signal; temperature carries another quarter. The band is
              conformally calibrated inside the training data, so its
              claimed 80% coverage is checked against reality above, not
              assumed.
            </p>
            <p className="mt-2">
              Forecasts and the band are the model&apos;s own outputs on
              measured NPCC demand; the test window is autumn, so
              June-type summer peaks are outside what this evaluation can
              demonstrate.
            </p>
            {data.drift?.note && (
              <p className="mt-2 text-faint">
                Note: metrics shown are recomputed from the current
                feature table and differ slightly from the training-time
                evaluation (MAPE 2.82%, coverage 87.0%).
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Metric({
  value,
  label,
  note,
  highlight,
}: {
  value: string;
  label: string;
  note: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={`rounded-lg border px-3 py-2.5 ${
        highlight
          ? "border-amber/40 bg-amber/[0.06]"
          : "border-line bg-panel/60"
      }`}
    >
      <p
        className={`font-display text-xl font-semibold tabular-nums ${
          highlight ? "text-amber" : "text-fg"
        }`}
      >
        {value}
      </p>
      <p className="mt-0.5 text-[11px] leading-tight text-fg">{label}</p>
      <p className="text-[10px] text-faint">{note}</p>
    </div>
  );
}

function Chart({
  rows,
}: {
  rows: [string, number, number, number, number, number][];
}) {
  const W = 940;
  const H = 240;
  const PADL = 44;
  const PADR = 8;
  const PADT = 8;
  const PADB = 20;
  if (rows.length < 2) return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const r of rows) {
    lo = Math.min(lo, r[3], r[1]);
    hi = Math.max(hi, r[4], r[1]);
  }
  const span = hi - lo || 1;
  const x = (i: number) =>
    PADL + (i / (rows.length - 1)) * (W - PADL - PADR);
  const y = (v: number) =>
    PADT + (1 - (v - lo) / span) * (H - PADT - PADB);

  const band =
    rows.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(r[4]).toFixed(1)}`).join("") +
    [...rows]
      .reverse()
      .map((r, j) => `L${x(rows.length - 1 - j).toFixed(1)},${y(r[3]).toFixed(1)}`)
      .join("") +
    "Z";
  const line = (k: 1 | 2) =>
    rows
      .map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(r[k]).toFixed(1)}`)
      .join("");

  // y gridlines at round GW steps
  const step = span > 12000 ? 4000 : 2000;
  const gys: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) gys.push(v);
  // month boundaries for x labels
  const labels: { i: number; text: string }[] = [];
  let last = "";
  rows.forEach((r, i) => {
    const m = r[0].slice(0, 7);
    if (m !== last) {
      labels.push({ i, text: r[0].slice(5, 10) });
      last = m;
    }
  });

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="mt-2 w-full"
      role="img"
      aria-label="Forecast vs actual demand over the test window"
    >
      {gys.map((v) => (
        <g key={v}>
          <line
            x1={PADL}
            x2={W - PADR}
            y1={y(v)}
            y2={y(v)}
            stroke="currentColor"
            className="text-line"
            strokeOpacity={0.4}
            strokeWidth={0.6}
          />
          <text
            x={PADL - 6}
            y={y(v) + 3}
            textAnchor="end"
            className="fill-current text-faint"
            fontSize={9}
          >
            {(v / 1000).toFixed(0)}k
          </text>
        </g>
      ))}
      <path d={band} fill="#D25920" fillOpacity={0.13} />
      <path d={line(1)} fill="none" stroke="#57534E" strokeWidth={1.1} />
      <path d={line(2)} fill="none" stroke="#D25920" strokeWidth={1.1} />
      {rows.map((r, i) =>
        r[5] ? (
          <circle
            key={i}
            cx={x(i)}
            cy={y(r[1])}
            r={2.4}
            fill="#B23A2E"
            stroke="#FFF"
            strokeWidth={0.6}
          />
        ) : null
      )}
      {labels.map((l) => (
        <text
          key={l.i}
          x={x(l.i)}
          y={H - 6}
          className="fill-current text-faint"
          fontSize={9}
        >
          {l.text}
        </text>
      ))}
    </svg>
  );
}
