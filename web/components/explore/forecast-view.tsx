"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import maplibregl from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Pause, Play } from "lucide-react";

/* Forecast view — two tabs:

   1. "Peak-day simulator" (primary): the LAG-FREE quantile model
      (weather + calendar, no demand history) generates a 24-hour national
      demand profile for a user-defined hypothetical day, split across
      DISCOs by the measured hourly shapes and balanced against each
      DISCO's available supply (with a real solar diurnal curve). A play
      control animates the district map through the day. Scenario
      simulation — NOT a forecast of any specific date.

   2. "Model performance": the lag-heavy forecaster's held-out test
      evaluation (Sep–Nov 2024) — the accuracy demonstration. */

const STYLE = "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";
const PK_BOUNDS: [[number, number], [number, number]] = [
  [60.5, 23.4],
  [77.6, 37.2],
];

/* Shortfall ramp — same buckets as the Demand view's shortfall mode. */
const SHORT_RAMP = ["#EEF0ED", "#F6DFC8", "#EFAE82", "#DE6B44", "#B23A2E"];
const SHORT_BREAKS = [0, 100, 300, 450];
function shortCls(mw: number): number {
  if (mw <= 0) return 0;
  for (let i = 1; i < SHORT_BREAKS.length; i++)
    if (mw <= SHORT_BREAKS[i]) return i;
  return SHORT_RAMP.length - 1;
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                     "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const PRESETS = [
  { label: "Typical summer evening", t: 38, m: 6, wk: 0 },
  { label: "Heatwave", t: 44, m: 6, wk: 0 },
  { label: "Extreme heatwave", t: 48, m: 6, wk: 0 },
] as const;

interface DaySim {
  label: string;
  base_mw: number;
  temps: number[];
  months: number[];
  amp_c: number;
  diurnal_w: number[];
  solar_cf: number[];
  handoff_c: number;
  slope_mwpc: number;
  band_note: string;
  supply_note: string;
  discos: {
    disco: string;
    w: number[];
    capability_mw: number;
    solar_cap_mw: number;
  }[];
  profiles: Record<string, number[][]>; // key t{T}_m{M}_w{W} -> 24x[q50,lo,hi]
}

export function ForecastView() {
  const [tab, setTab] = useState<"sim" | "eval">("sim");
  return (
    <div className="h-full overflow-y-auto px-4 py-4 sm:px-6">
      <div className="mx-auto max-w-[980px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold text-fg">
            {tab === "sim"
              ? "Peak-day simulator"
              : "Demand forecaster · held-out test period"}
          </h2>
          <div className="flex gap-0.5 rounded-md border border-line p-0.5">
            {(
              [
                ["sim", "Simulator"],
                ["eval", "Model performance"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`rounded px-2.5 py-1 text-[11px] ${
                  tab === id
                    ? "bg-amber/15 font-semibold text-amber"
                    : "text-muted hover:text-fg"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {tab === "sim" ? <DaySimPanel /> : <EvalPanel />}
      </div>
    </div>
  );
}

/* ── Peak-day simulator ─────────────────────────────────────────────── */

function DaySimPanel() {
  const [sim, setSim] = useState<DaySim | null>(null);
  const [discoOfDistrict, setDiscoOfDistrict] = useState<Record<
    string,
    string | null
  > | null>(null);
  const [error, setError] = useState(false);

  const [tempC, setTempC] = useState(38);
  const [month, setMonth] = useState(6);
  const [weekend, setWeekend] = useState(false);
  const [hour, setHour] = useState(21);
  const [playing, setPlaying] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mapReadyRef = useRef(false);

  useEffect(() => {
    Promise.all([
      fetch("/data/day_sim.json").then((r) => r.json() as Promise<DaySim>),
      fetch("/data/district_demand.json").then((r) => r.json()),
    ])
      .then(([s, dd]) => {
        setSim(s);
        setDiscoOfDistrict(
          Object.fromEntries(
            Object.entries(dd.districts as Record<string, { disco: string | null }>)
              .map(([p, d]) => [p, d.disco])
          )
        );
      })
      .catch(() => setError(true));
  }, []);

  // 24h national profile for the selected condition, interpolating
  // between the precomputed 2°C grid steps
  const day = useMemo(() => {
    if (!sim) return null;
    const key = (t: number) => `t${t}_m${month}_w${weekend ? 1 : 0}`;
    const t0 = Math.max(
      sim.temps[0],
      Math.min(sim.temps[sim.temps.length - 1] - 2,
               2 * Math.floor(tempC / 2))
    );
    const a = sim.profiles[key(t0)];
    const b = sim.profiles[key(t0 + 2)] ?? a;
    const f = Math.min(1, Math.max(0, (tempC - t0) / 2));
    const nat = Array.from({ length: 24 }, (_, h) => ({
      q50: a[h][0] + f * (b[h][0] - a[h][0]),
      lo: a[h][1] + f * (b[h][1] - a[h][1]),
      hi: a[h][2] + f * (b[h][2] - a[h][2]),
    }));
    const tOf = (h: number) => tempC - sim.amp_c * (1 - sim.diurnal_w[h]);

    // DISCO split + hourly balance
    const wSum = Array.from({ length: 24 }, (_, h) =>
      sim.discos.reduce((acc, d) => acc + d.w[h], 0)
    );
    const discoShort = sim.discos.map((d) => ({
      disco: d.disco,
      short: Array.from({ length: 24 }, (_, h) => {
        const dem = nat[h].q50 * (d.w[h] / wSum[h]);
        const cap = d.capability_mw + d.solar_cap_mw * sim.solar_cf[h];
        return Math.max(0, dem - cap);
      }),
    }));
    const natShort = Array.from({ length: 24 }, (_, h) =>
      discoShort.reduce((acc, d) => acc + d.short[h], 0)
    );

    // summary readouts
    let peakH = 0;
    let shortPeakH = 0;
    for (let h = 0; h < 24; h++) {
      if (nat[h].q50 > nat[peakH].q50) peakH = h;
      if (natShort[h] > natShort[shortPeakH]) shortPeakH = h;
    }
    const affected = discoShort
      .map((d) => ({
        disco: d.disco,
        hours: d.short.filter((v) => v > 0.5).length,
        peak: Math.max(...d.short),
      }))
      .filter((d) => d.hours > 0)
      .sort((x, y) => y.peak - x.peak);

    return {
      nat,
      natShort,
      discoShort,
      tOf,
      peakH,
      shortPeakH,
      unservedMwh: natShort.reduce((a2, v) => a2 + v, 0),
      deficitHours: natShort.filter((v) => v > 0.5).length,
      affected,
    };
  }, [sim, tempC, month, weekend]);

  // map init
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: STYLE,
      bounds: PK_BOUNDS,
      fitBoundsOptions: { padding: 20 },
      minZoom: 4.2,
      attributionControl: false,
    });
    mapRef.current = map;
    map.addControl(
      new maplibregl.AttributionControl({ compact: true }),
      "bottom-left"
    );
    map.on("load", async () => {
      const [districts, provinces, mask] = await Promise.all([
        fetch("/data/pk_districts_simplified.geojson").then((r) => r.json()),
        fetch("/data/provinces.geojson").then((r) => r.json()),
        fetch("/data/pk_mask.geojson").then((r) => r.json()),
      ]);
      map.addSource("districts", { type: "geojson", data: districts });
      map.addSource("provinces", { type: "geojson", data: provinces });
      map.addSource("pk-mask", { type: "geojson", data: mask });
      map.addLayer({
        id: "district-fill",
        type: "fill",
        source: "districts",
        paint: { "fill-color": SHORT_RAMP[0], "fill-opacity": 0.75 },
      });
      map.setPaintProperty("district-fill", "fill-color-transition" as any, {
        duration: 250,
        delay: 0,
      });
      map.addLayer({
        id: "pk-mask",
        type: "fill",
        source: "pk-mask",
        paint: { "fill-color": "#E8E7E3", "fill-opacity": 0.55 },
      });
      map.addLayer({
        id: "district-bounds",
        type: "line",
        source: "districts",
        paint: {
          "line-color": "#FFFFFF",
          "line-opacity": 0.35,
          "line-width": 0.6,
          "line-blur": 1.2,
        },
      });
      map.addLayer({
        id: "province-bounds",
        type: "line",
        source: "provinces",
        paint: { "line-color": "#8A8275", "line-opacity": 0.5, "line-width": 1 },
      });
      mapReadyRef.current = true;
    });
    return () => {
      map.remove();
      mapRef.current = null;
      mapReadyRef.current = false;
    };
  }, []);

  // recolor districts for the current hour
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current || !day || !discoOfDistrict) return;
    if (!map.getLayer("district-fill")) return;
    const shortOf = Object.fromEntries(
      day.discoShort.map((d) => [d.disco, d.short[hour]])
    );
    const expr: any[] = ["match", ["get", "adm2_pcode"]];
    for (const [pcode, disco] of Object.entries(discoOfDistrict)) {
      const u = disco ? shortOf[disco] ?? 0 : 0;
      expr.push(pcode, SHORT_RAMP[shortCls(u)]);
    }
    expr.push(SHORT_RAMP[0]);
    map.setPaintProperty("district-fill", "fill-color", expr as any);
  }, [day, hour, discoOfDistrict]);

  // play control
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setHour((h) => (h + 1) % 24), 650);
    return () => clearInterval(id);
  }, [playing]);

  if (error)
    return (
      <p className="mt-6 text-sm text-muted">
        Simulator data failed to load.
      </p>
    );
  if (!sim || !day)
    return (
      <div className="mt-10 flex items-center gap-2 text-sm text-muted">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading simulator…
      </div>
    );

  const tNow = day.tOf(hour);
  const extrapNow = tNow > sim.handoff_c;

  return (
    <div className="mt-3">
      <p className="max-w-[72ch] text-xs leading-relaxed text-muted">
        Define a hypothetical day and watch the model play it out: the
        lag-free quantile model (weather + calendar only) generates the
        24-hour national profile, split across DISCOs by their measured
        hourly shapes and balanced against each DISCO&apos;s available
        supply — solar follows the real diurnal curve, so shortfall
        appears at sunset and peaks in the evening. Scenario simulation,
        not a forecast of a specific date; derived throughout.
      </p>

      <div className="mt-3 grid gap-3 lg:grid-cols-[280px_1fr]">
        {/* controls + readouts */}
        <div className="space-y-3">
          <div className="rounded-lg border border-line bg-panel/60 p-3">
            <div className="flex flex-wrap gap-1">
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  onClick={() => {
                    setTempC(p.t);
                    setMonth(p.m);
                    setWeekend(Boolean(p.wk));
                  }}
                  className={`rounded-full border px-2 py-0.5 text-[10px] ${
                    tempC === p.t && month === p.m && weekend === Boolean(p.wk)
                      ? "border-amber/50 bg-amber/10 text-amber"
                      : "border-line text-muted hover:text-fg"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <label className="mt-3 block text-[10px] font-semibold uppercase tracking-wider text-faint">
              Peak temperature ·{" "}
              <span className="tabular-nums text-fg">{tempC}°C</span>
              {tempC > sim.handoff_c + sim.amp_c * 0 && tempC > 33 && (
                <span className="ml-1 normal-case italic text-amber-700/80">
                  hottest hours extrapolated
                </span>
              )}
            </label>
            <div className="relative mt-1">
              <div
                className="pointer-events-none absolute top-1/2 h-1 -translate-y-1/2 rounded-r bg-amber-600/25"
                style={{ left: `${((33 - 20) / (48 - 20)) * 100}%`, right: 0 }}
              />
              <input
                type="range"
                min={20}
                max={48}
                step={1}
                value={tempC}
                onChange={(e) => setTempC(Number(e.target.value))}
                aria-label="Peak temperature"
                className="relative w-full accent-amber-600"
              />
            </div>

            <div className="mt-2 grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-faint">
                  Month
                </label>
                <select
                  value={month}
                  onChange={(e) => setMonth(Number(e.target.value))}
                  className="mt-1 w-full rounded-md border border-line bg-elevated px-2 py-1 text-xs text-fg"
                >
                  {sim.months.map((m) => (
                    <option key={m} value={m}>
                      {MONTH_NAMES[m - 1]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-faint">
                  Day type
                </label>
                <div className="mt-1 flex rounded-md border border-line text-[11px]">
                  {(["Weekday", "Weekend"] as const).map((d, i) => (
                    <button
                      key={d}
                      onClick={() => setWeekend(i === 1)}
                      className={`flex-1 rounded py-1 ${
                        weekend === (i === 1)
                          ? "bg-amber/15 font-semibold text-amber"
                          : "text-muted hover:text-fg"
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* summary readouts */}
          <div className="rounded-lg border border-line bg-panel/60 p-3 text-xs">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
              Simulated day
            </p>
            <dl className="mt-1.5 space-y-1 tabular-nums">
              <div className="flex justify-between">
                <dt className="text-muted">Peak demand</dt>
                <dd className="text-fg">
                  {Math.round(day.nat[day.peakH].q50).toLocaleString()} MW ·{" "}
                  {String(day.peakH).padStart(2, "0")}:00
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Peak shortfall</dt>
                <dd
                  className={
                    day.natShort[day.shortPeakH] > 0
                      ? "font-semibold text-[#B23A2E]"
                      : "text-fg"
                  }
                >
                  {day.natShort[day.shortPeakH] > 0
                    ? `${Math.round(
                        day.natShort[day.shortPeakH]
                      ).toLocaleString()} MW · ${String(
                        day.shortPeakH
                      ).padStart(2, "0")}:00`
                    : "none"}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Unserved energy</dt>
                <dd className="text-fg">
                  {Math.round(day.unservedMwh).toLocaleString()} MWh
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Hours in deficit</dt>
                <dd className="text-fg">{day.deficitHours} / 24</dd>
              </div>
            </dl>
            {day.affected.length > 0 && (
              <>
                <p className="mt-2 text-[10px] font-semibold uppercase tracking-wider text-faint">
                  DISCOs affected
                </p>
                <ul className="mt-1 space-y-0.5 tabular-nums">
                  {day.affected.map((d) => (
                    <li key={d.disco} className="flex justify-between">
                      <span className="text-fg">{d.disco}</span>
                      <span className="text-muted">
                        {d.hours} h · peak{" "}
                        {Math.round(d.peak).toLocaleString()} MW
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>

        {/* map + hour controls + curves */}
        <div className="space-y-2">
          <div className="relative h-[380px] overflow-hidden rounded-lg border border-line">
            <div ref={containerRef} className="h-full w-full" />
            <div className="absolute left-2 top-2 z-10 rounded-md border border-line bg-panel/90 px-2.5 py-1.5 backdrop-blur-sm">
              <span className="font-display text-lg font-semibold tabular-nums text-ink">
                {String(hour).padStart(2, "0")}:00
              </span>
              <span className="ml-2 text-[11px] tabular-nums text-muted">
                {tNow.toFixed(1)}°C
                {extrapNow && (
                  <span className="italic text-amber-700/80"> · extrapolated</span>
                )}
              </span>
              <div className="mt-0.5 text-[11px] tabular-nums text-muted">
                {Math.round(day.nat[hour].q50).toLocaleString()} MW demand ·{" "}
                <span
                  className={
                    day.natShort[hour] > 0 ? "font-semibold text-[#B23A2E]" : ""
                  }
                >
                  {Math.round(day.natShort[hour]).toLocaleString()} MW short
                </span>
              </div>
            </div>
            {/* legend */}
            <div className="absolute bottom-2 right-2 z-10 rounded-md border border-line bg-panel/85 px-2 py-1.5 text-[9px] text-faint backdrop-blur-sm">
              <div className="flex items-end gap-0">
                {SHORT_RAMP.map((c, i) => (
                  <div key={c} className="flex flex-col items-center">
                    <span className="h-2.5 w-7" style={{ backgroundColor: c }} />
                    <span className="mt-0.5 w-7 text-center tabular-nums">
                      {i === 0
                        ? "0"
                        : i < SHORT_RAMP.length - 1
                        ? `≤${SHORT_BREAKS[i]}`
                        : `>${SHORT_BREAKS[SHORT_BREAKS.length - 1]}`}
                    </span>
                  </div>
                ))}
              </div>
              <p className="mt-0.5">DISCO unserved MW · on districts</p>
            </div>
          </div>

          {/* play + scrubber */}
          <div className="flex items-center gap-2 rounded-lg border border-line bg-panel/60 px-3 py-2">
            <button
              onClick={() => setPlaying((p) => !p)}
              aria-label={playing ? "Pause" : "Play through the day"}
              className="grid h-7 w-7 place-items-center rounded-full border border-amber/40 bg-amber/10 text-amber hover:bg-amber/20"
            >
              {playing ? (
                <Pause className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5 pl-0.5" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={23}
              step={1}
              value={hour}
              onChange={(e) => setHour(Number(e.target.value))}
              aria-label="Hour of day"
              className="w-full accent-amber-600"
            />
            <span className="w-12 text-right text-[11px] tabular-nums text-muted">
              {String(hour).padStart(2, "0")}:00
            </span>
          </div>

          <DayCurves sim={sim} day={day} hour={hour} onPick={setHour} />
          <p className="text-[9px] leading-snug text-faint">
            {sim.band_note}. {sim.supply_note}
          </p>
        </div>
      </div>
    </div>
  );
}

/* demand (with band) + shortfall curves across the 24 hours */
function DayCurves({
  sim,
  day,
  hour,
  onPick,
}: {
  sim: DaySim;
  day: NonNullable<ReturnType<typeof useDayType>>;
  hour: number;
  onPick: (h: number) => void;
}) {
  const W = 680;
  const H = 150;
  const PADL = 42;
  const PADR = 8;
  const PADT = 8;
  const PADB = 16;
  let lo = Infinity;
  let hi = -Infinity;
  for (let h = 0; h < 24; h++) {
    lo = Math.min(lo, day.nat[h].lo);
    hi = Math.max(hi, day.nat[h].hi);
  }
  lo = Math.min(lo, 0 + lo * 0); // keep demand scale; shortfall has own scale
  const span = hi - lo || 1;
  const x = (h: number) => PADL + (h / 23) * (W - PADL - PADR);
  const y = (v: number) => PADT + (1 - (v - lo) / span) * (H - PADT - PADB);
  const maxShort = Math.max(...day.natShort, 1);
  const yS = (v: number) =>
    H - PADB - (v / maxShort) * (H - PADT - PADB) * 0.55;

  const path = (get: (h: number) => number) =>
    Array.from({ length: 24 }, (_, h) =>
      `${h ? "L" : "M"}${x(h).toFixed(1)},${y(get(h)).toFixed(1)}`
    ).join("");
  const band =
    Array.from({ length: 24 }, (_, h) =>
      `${h ? "L" : "M"}${x(h).toFixed(1)},${y(day.nat[h].hi).toFixed(1)}`
    ).join("") +
    Array.from({ length: 24 }, (_, i) => {
      const h = 23 - i;
      return `L${x(h).toFixed(1)},${y(day.nat[h].lo).toFixed(1)}`;
    }).join("") +
    "Z";
  const shortArea =
    `M${x(0).toFixed(1)},${(H - PADB).toFixed(1)}` +
    Array.from({ length: 24 }, (_, h) =>
      `L${x(h).toFixed(1)},${yS(day.natShort[h]).toFixed(1)}`
    ).join("") +
    `L${x(23).toFixed(1)},${(H - PADB).toFixed(1)}Z`;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full rounded-lg border border-line bg-panel/60"
      role="img"
      aria-label="Simulated demand and shortfall across the day"
    >
      {/* extrapolated-hour ticks along the base */}
      {Array.from({ length: 24 }, (_, h) =>
        day.tOf(h) > sim.handoff_c ? (
          <rect
            key={h}
            x={x(h) - 1.5}
            y={H - PADB + 3}
            width={3}
            height={3}
            fill="#B45309"
            opacity={0.5}
          />
        ) : null
      )}
      <path d={band} fill="#D25920" fillOpacity={0.12} />
      <path d={shortArea} fill="#B23A2E" fillOpacity={0.28} />
      <path
        d={path((h) => day.nat[h].q50)}
        fill="none"
        stroke="#D25920"
        strokeWidth={1.4}
      />
      {/* current hour marker */}
      <line
        x1={x(hour)}
        x2={x(hour)}
        y1={PADT}
        y2={H - PADB}
        stroke="#57534E"
        strokeWidth={1}
        strokeDasharray="3,2"
      />
      {[0, 6, 12, 18, 23].map((h) => (
        <text
          key={h}
          x={x(h)}
          y={H - 4}
          textAnchor="middle"
          className="fill-current text-faint"
          fontSize={8.5}
        >
          {String(h).padStart(2, "0")}
        </text>
      ))}
      {[lo, (lo + hi) / 2, hi].map((v) => (
        <text
          key={v}
          x={PADL - 5}
          y={y(v) + 3}
          textAnchor="end"
          className="fill-current text-faint"
          fontSize={8.5}
        >
          {(v / 1000).toFixed(0)}k
        </text>
      ))}
      {/* invisible hit strips for scrubbing by click */}
      {Array.from({ length: 24 }, (_, h) => (
        <rect
          key={h}
          x={x(h) - (W - PADL - PADR) / 46}
          y={0}
          width={(W - PADL - PADR) / 23}
          height={H}
          fill="transparent"
          className="cursor-pointer"
          onClick={() => onPick(h)}
        />
      ))}
    </svg>
  );
}

/* helper only for typing DayCurves' `day` prop */
function useDayType() {
  return null as null | {
    nat: { q50: number; lo: number; hi: number }[];
    natShort: number[];
    discoShort: { disco: string; short: number[] }[];
    tOf: (h: number) => number;
    peakH: number;
    shortPeakH: number;
    unservedMwh: number;
    deficitHours: number;
    affected: { disco: string; hours: number; peak: number }[];
  };
}

/* ── Model performance (the lag-heavy forecaster's held-out backtest) ── */

interface ForecastEval {
  label: string;
  test_window: [string, string];
  n_hours: number;
  metrics: {
    mape_pct: number;
    rmse_mw: number;
    coverage_80: number;
    mean_band_mw: number;
  };
  drift?: { note: string | null };
  top50: {
    mape_pct: number;
    bias_mw: number;
    coverage: number;
    range_mw: [number, number];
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

function EvalPanel() {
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
      <p className="mt-6 text-sm text-muted">
        Forecast evaluation data failed to load.
      </p>
    );
  if (!data)
    return (
      <div className="mt-10 flex items-center gap-2 text-sm text-muted">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading forecast evaluation…
      </div>
    );

  const maxImp = data.importances[0][1];

  return (
    <div>
      <p className="mt-1 max-w-[70ch] text-xs leading-relaxed text-muted">
        The lag-heavy forecaster (recent demand + weather + calendar) on
        three months it never saw in training (Sep–Nov 2024), with the 80%
        conformal band. Historical demonstration — the demand series ends
        Jun-2025. The simulator tab uses the separate lag-free model.
      </p>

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
        <EvalChart rows={view} />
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
          {Math.round(data.top50.coverage * 100)}% band coverage.
        </p>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="rounded-lg border border-line bg-panel/60 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-faint">
            What drives the forecast
          </p>
          <ul className="mt-2 space-y-1.5">
            {data.importances.map(([f, share]) => (
              <li key={f} className="text-[11px] tabular-nums">
                <div className="flex justify-between">
                  <span className="text-fg">{FEATURE_LABELS[f] ?? f}</span>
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
            Yesterday&apos;s demand at the same hour carries about half the
            signal; temperature carries another quarter. The band is
            conformally calibrated inside the training data, so its claimed
            80% coverage is checked against reality above, not assumed.
          </p>
          <p className="mt-2">
            The test window is autumn, so June-type summer peaks are outside
            what this evaluation can demonstrate.
          </p>
          {data.drift?.note && (
            <p className="mt-2 text-faint">
              Note: metrics shown are recomputed from the current feature
              table and differ slightly from the training-time evaluation
              (MAPE 2.82%, coverage 87.0%).
            </p>
          )}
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

function EvalChart({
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
  const x = (i: number) => PADL + (i / (rows.length - 1)) * (W - PADL - PADR);
  const y = (v: number) => PADT + (1 - (v - lo) / span) * (H - PADT - PADB);

  const band =
    rows
      .map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(r[4]).toFixed(1)}`)
      .join("") +
    [...rows]
      .reverse()
      .map(
        (r, j) =>
          `L${x(rows.length - 1 - j).toFixed(1)},${y(r[3]).toFixed(1)}`
      )
      .join("") +
    "Z";
  const line = (k: 1 | 2) =>
    rows
      .map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(r[k]).toFixed(1)}`)
      .join("");

  const step = span > 12000 ? 4000 : 2000;
  const gys: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) gys.push(v);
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
