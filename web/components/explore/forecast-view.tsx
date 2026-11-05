"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { applyLabelLanguage } from "./basemap-labels";
import maplibregl from "maplibre-gl";

import { addDisputedDepiction } from "./disputed-layer";
import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Pause, Play, X } from "lucide-react";
import { useIsNarrow } from "./use-narrow";

/* Forecast view - two tabs:

   1. "Peak-day simulator" (primary): the measured FY25 national hourly
      shape (midday trough, 23:00 peak) scaled by the lag-free model's
      evening response for a user-defined day (temperature, month, day
      type). Hourly pool-rule balance across DISCOs with a real solar
      diurnal curve; shortfall allocated to districts by demand share
      (modelled). A play control animates the district map through the
      day. Scenario simulation, NOT a forecast of any specific date.

   2. "Model performance": the lag-heavy forecaster's held-out test
      evaluation (Sep–Nov 2024), the accuracy demonstration. */

const STYLE = "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";
const PK_BOUNDS: [[number, number], [number, number]] = [
  [60.5, 23.4],
  [78.0, 37.2],
];

/* Shortfall ramp (shared hues with the Demand view); district-level
   buckets, since allocated district numbers run smaller than DISCO ones. */
const SHORT_RAMP = ["#EEF0ED", "#F6DFC8", "#EFAE82", "#DE6B44", "#B23A2E"];
const DIST_BREAKS = [0, 25, 75, 200];
function distCls(mw: number): number {
  if (mw <= 0.5) return 0;
  for (let i = 1; i < DIST_BREAKS.length; i++)
    if (mw <= DIST_BREAKS[i]) return i;
  return SHORT_RAMP.length - 1;
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                     "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/* Evening (demand-weighted) reference temps: 33°C = measured FY25 base. */
const PRESETS = [
  { label: "Typical summer evening", t: 33, m: 6, wk: 0 },
  { label: "Heatwave", t: 41, m: 6, wk: 0 },
  { label: "Extreme heatwave", t: 47, m: 6, wk: 0 },
] as const;

interface DaySim {
  label: string;
  base_mw: number;
  s_nat: number[]; // measured FY25 national shape, 23:00 peak = 1
  temps: number[];
  months: number[];
  amp_c: number;
  diurnal_w: number[];
  h_ref: number;
  solar_cf: number[];
  handoff_c: number;
  slope_mwpc: number;
  capability_mw: number; // national 23:00 delivered capability
  solar_nat_mw: number;
  band_note: string;
  supply_note: string;
  alloc_note: string;
  discos: {
    disco: string;
    w: number[];
    capability_mw: number;
    solar_cap_mw: number;
  }[];
  levels: Record<string, number[]>; // key t{T}_m{M}_w{W} -> [d23, lo, hi]
}

interface DistrictInfo {
  pcode: string;
  name: string;
  disco: string | null;
  baseMw: number;
}

interface DistrictDay {
  pcode: string;
  name: string;
  disco: string;
  short: number[]; // 24 modelled-allocation MW values
  totalMwh: number;
  hours: number;
}

interface DayResult {
  nat: { q50: number; lo: number; hi: number }[];
  natShort: number[];
  districtDay: DistrictDay[];
  byPcode: Record<string, DistrictDay>;
  tOf: (h: number) => number;
  peakH: number;
  shortPeakH: number;
  unservedMwh: number;
  deficitHours: number;
  affected: { disco: string; hours: number; peak: number }[];
  topDay: DistrictDay[];
}

export function ForecastView() {
  const [tab, setTab] = useState<"sim" | "eval">("sim");
  return (
    // pt-14 on phones clears the console's floating Grid/Demand/Forecast tabs,
    // which sit centred over the top of this panel.
    <div className="h-full overflow-y-auto px-4 pb-4 pt-14 sm:px-6 sm:pt-4">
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
        <IntensityCard />
      </div>
    </div>
  );
}

/* ── Peak-day simulator ─────────────────────────────────────────────── */

function DaySimPanel() {
  const [sim, setSim] = useState<DaySim | null>(null);
  const [districts, setDistricts] = useState<DistrictInfo[] | null>(null);
  const [error, setError] = useState(false);

  const [tempC, setTempC] = useState(33);
  const [month, setMonth] = useState(6);
  const [weekend, setWeekend] = useState(false);
  const [hour, setHour] = useState(21);
  const [playing, setPlaying] = useState(false);
  // Phone layout: the district list and the colour key move off the map and
  // into a sheet, so the map is not covered on both sides at 390px.
  const narrow = useIsNarrow();
  const [sheet, setSheet] = useState<"districts" | "legend" | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const hourRef = useRef(hour);
  const dayRef = useRef<DayResult | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/data/day_sim.json").then((r) => r.json() as Promise<DaySim>),
      fetch("/data/district_demand.json").then((r) => r.json()),
    ])
      .then(([s, dd]) => {
        setSim(s);
        setDistricts(
          Object.entries(
            dd.districts as Record<
              string,
              { name: string; disco: string | null; mw: number[] }
            >
          ).map(([pcode, d]) => ({
            pcode,
            name: d.name,
            disco: d.disco,
            baseMw: d.mw[0],
          }))
        );
      })
      .catch(() => setError(true));
  }, []);

  // 24h day for the selected condition: measured FY25 shape x the
  // model's evening response level (interpolated between 2°C grid steps),
  // hourly pool-rule balance, and MODELLED district allocation.
  const day: DayResult | null = useMemo(() => {
    if (!sim || !districts) return null;
    const key = (t: number) => `t${t}_m${month}_w${weekend ? 1 : 0}`;
    const t0 = Math.max(
      sim.temps[0],
      Math.min(sim.temps[sim.temps.length - 1] - 2, 2 * Math.floor(tempC / 2))
    );
    const a = sim.levels[key(t0)];
    const b = sim.levels[key(t0 + 2)] ?? a;
    const f = Math.min(1, Math.max(0, (tempC - t0) / 2));
    const lerp = (i: number) => a[i] + f * (b[i] - a[i]);
    const d23 = lerp(0);
    const lo23 = lerp(1);
    const hi23 = lerp(2);

    const nat = sim.s_nat.map((s) => ({
      q50: s * d23,
      lo: s * lo23,
      hi: s * hi23,
    }));

    // pool rule per hour: national shortfall vs national capability,
    // shared across deficit DISCOs pro-rata to residual deficit
    const wSum = Array.from({ length: 24 }, (_, h) =>
      sim.discos.reduce((acc, d) => acc + d.w[h], 0)
    );
    const natShort: number[] = [];
    const discoShort = sim.discos.map(() => Array(24).fill(0));
    for (let h = 0; h < 24; h++) {
      const capNat = sim.capability_mw + sim.solar_nat_mw * sim.solar_cf[h];
      const s = Math.max(0, nat[h].q50 - capNat);
      natShort.push(s);
      if (s <= 0) continue;
      const deficits = sim.discos.map((d) => {
        const dem = nat[h].q50 * (d.w[h] / wSum[h]);
        const cap = d.capability_mw + d.solar_cap_mw * sim.solar_cf[h];
        return Math.max(0, dem - cap);
      });
      const defSum = deficits.reduce((x, y) => x + y, 0);
      if (defSum <= 0) continue;
      sim.discos.forEach((_, i) => {
        discoShort[i][h] = (s * deficits[i]) / defSum;
      });
    }

    // district allocation (MODELLED): DISCO shortfall split by each
    // district's share of that DISCO's base-year demand
    const discoIdx = Object.fromEntries(sim.discos.map((d, i) => [d.disco, i]));
    const discoBase: Record<string, number> = {};
    for (const d of districts) {
      if (d.disco && d.baseMw > 0)
        discoBase[d.disco] = (discoBase[d.disco] ?? 0) + d.baseMw;
    }
    const districtDay: DistrictDay[] = districts
      .filter((d) => d.disco && d.baseMw > 0 && discoIdx[d.disco!] != null)
      .map((d) => {
        const share = d.baseMw / discoBase[d.disco!];
        const short = discoShort[discoIdx[d.disco!]].map((v) => v * share);
        const totalMwh = short.reduce((x, y) => x + y, 0);
        return {
          pcode: d.pcode,
          name: d.name,
          disco: d.disco!,
          short,
          totalMwh,
          hours: short.filter((v) => v > 0.5).length,
        };
      });

    let shortPeakH = 0;
    let peakH = 0;
    for (let h = 0; h < 24; h++) {
      if (nat[h].q50 > nat[peakH].q50) peakH = h;
      if (natShort[h] > natShort[shortPeakH]) shortPeakH = h;
    }
    const affected = sim.discos
      .map((d, i) => ({
        disco: d.disco,
        hours: discoShort[i].filter((v) => v > 0.5).length,
        peak: Math.max(...discoShort[i]),
      }))
      .filter((d) => d.hours > 0)
      .sort((x, y) => y.peak - x.peak);

    return {
      nat,
      natShort,
      districtDay,
      byPcode: Object.fromEntries(districtDay.map((d) => [d.pcode, d])),
      tOf: (h: number) =>
        tempC + sim.amp_c * (sim.diurnal_w[h] - sim.diurnal_w[sim.h_ref]),
      peakH,
      shortPeakH,
      unservedMwh: natShort.reduce((x, y) => x + y, 0),
      deficitHours: natShort.filter((v) => v > 0.5).length,
      affected,
      topDay: [...districtDay]
        .sort((x, y) => y.totalMwh - x.totalMwh)
        .slice(0, 10)
        .filter((d) => d.totalMwh > 0.5),
    };
  }, [sim, districts, tempC, month, weekend]);
  dayRef.current = day;
  hourRef.current = hour;

  const topNow = useMemo(() => {
    if (!day) return [];
    return [...day.districtDay]
      .sort((x, y) => y.short[hour] - x.short[hour])
      .slice(0, 10)
      .filter((d) => d.short[hour] > 0.5);
  }, [day, hour]);

  // map init - the container is ALWAYS mounted (the earlier version
  // returned a loading stub without the map div, so the map never
  // initialized and the pane stayed blank)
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
      // basemap place labels stay in English at every zoom
      applyLabelLanguage(map);
      map.resize(); // guard against a hidden/0-size container at init
      requestAnimationFrame(() => map.resize());
      const [geo, provinces, mask, kashmir] = await Promise.all([
        fetch("/data/pk_districts_simplified.geojson").then((r) => r.json()),
        fetch("/data/provinces.geojson").then((r) => r.json()),
        fetch("/data/pk_mask.geojson").then((r) => r.json()),
        fetch("/data/kashmir_region.geojson")
          .then((r) => r.json())
          .catch(() => null),
      ]);
      map.addSource("districts", { type: "geojson", data: geo });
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
      /* Above the mask, so Ladakh is not dimmed by a hole cut only for
         Pakistan. See disputed-layer.ts. */
      addDisputedDepiction(map, kashmir, {
        fillColor: SHORT_RAMP[0],
        fillOpacity: 0.75,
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

      // hover: this district's MW short at the current hour + hours in
      // deficit so far in the animation
      const popup = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        maxWidth: "250px",
      });
      map.on("mousemove", "district-fill", (e) => {
        const f = e.features?.[0];
        const d = dayRef.current?.byPcode[String(f?.properties?.adm2_pcode)];
        if (!f) return;
        const h = hourRef.current;
        const soFar = d
          ? d.short.slice(0, h + 1).filter((v) => v > 0.5).length
          : 0;
        popup
          .setLngLat(e.lngLat)
          .setHTML(
            d
              ? `<strong>${d.name}</strong> · ${d.disco}<br/>` +
                  `${Math.round(d.short[h]).toLocaleString("en-PK")} MW short at ` +
                  `${String(h).padStart(2, "0")}:00` +
                  `<br/>${soFar} h in deficit so far today` +
                  `<br/><em>modelled allocation of the DISCO shortfall</em>`
              : `<strong>${String(
                  f.properties?.adm2_name ?? "district"
                )}</strong><br/>no allocated demand`
          )
          .addTo(map);
      });
      map.on("mouseleave", "district-fill", () => popup.remove());
      setMapReady(true);
    });
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // recolor districts for the current hour (district-level values)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !day || !map.getLayer("district-fill")) return;
    const expr: any[] = ["match", ["get", "adm2_pcode"]];
    for (const d of day.districtDay) {
      expr.push(d.pcode, SHORT_RAMP[distCls(d.short[hour])]);
    }
    expr.push(SHORT_RAMP[0]);
    map.setPaintProperty("district-fill", "fill-color", expr as any);
  }, [day, hour, mapReady]);

  // play control
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setHour((h) => (h + 1) % 24), 650);
    return () => clearInterval(id);
  }, [playing]);

  if (error)
    return (
      <p className="mt-6 text-sm text-muted">Simulator data failed to load.</p>
    );

  const extrap = sim ? tempC > sim.handoff_c : false;

  return (
    <div className="mt-3">
      <p className="max-w-[72ch] text-xs leading-relaxed text-muted">
        Define a hypothetical day and watch it play out. The simulated day
        follows the measured FY25 national hourly shape (midday trough,
        23:00 peak); your temperature, month and day type scale the whole
        profile through the model&apos;s evening response. Each hour the
        pool rule balances every DISCO against available supply, with
        solar following its real diurnal curve, so shortfall appears at
        sunset and peaks in the evening. Scenario simulation, not a
        forecast of a specific date; district figures are modelled
        allocations.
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
              Evening temperature ·{" "}
              <span className="tabular-nums text-fg">{tempC}°C</span>
              {extrap && (
                <span className="ml-1 normal-case italic text-amber-700/80">
                  extrapolated · 377 MW/°C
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
                aria-label="Evening temperature (demand-weighted)"
                className="relative w-full accent-amber-600"
              />
            </div>
            <p className="mt-0.5 text-[9px] tabular-nums text-faint">
              33°C = measured FY25 evening reference · afternoon runs
              ~4.5°C hotter on the display curve
            </p>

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
                  {(sim?.months ?? [6]).map((m) => (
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
          {day && (
            <div className="rounded-lg border border-line bg-panel/60 p-3 text-xs">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
                Simulated day
              </p>
              <dl className="mt-1.5 space-y-1 tabular-nums">
                <div className="flex justify-between">
                  <dt className="text-muted">Peak demand</dt>
                  <dd className="text-fg">
                    {Math.round(day.nat[day.peakH].q50).toLocaleString("en-PK")} MW ·{" "}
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
                        ).toLocaleString("en-PK")} MW · ${String(
                          day.shortPeakH
                        ).padStart(2, "0")}:00`
                      : "none"}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted">Unserved energy</dt>
                  <dd className="text-fg">
                    {Math.round(day.unservedMwh).toLocaleString("en-PK")} MWh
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
                          {Math.round(d.peak).toLocaleString("en-PK")} MW
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}

          {/* top districts across the whole day */}
          {day && day.topDay.length > 0 && (
            <div className="rounded-lg border border-line bg-panel/60 p-3 text-xs">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
                Hardest-hit districts · full day
              </p>
              <ul className="mt-1 space-y-0.5 tabular-nums">
                {day.topDay.map((d, i) => (
                  <li key={d.pcode} className="flex justify-between gap-2">
                    <span className="truncate text-fg">
                      {i + 1}. {d.name}
                      <span className="text-faint"> · {d.disco}</span>
                    </span>
                    <span className="whitespace-nowrap text-muted">
                      {Math.round(d.totalMwh).toLocaleString("en-PK")} MWh · {d.hours} h
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[9px] leading-snug text-faint">
                Modelled allocation: DISCO shortfall split by district
                demand share.
              </p>
            </div>
          )}
        </div>

        {/* map + hour controls + curves */}
        <div className="space-y-2">
          <div className="relative h-[440px] overflow-hidden rounded-lg border border-line sm:h-[380px]">
            <div ref={containerRef} className="h-full w-full" />
            {(!sim || !day) && !error && (
              <div className="absolute inset-0 z-20 grid place-items-center bg-panel/50">
                <span className="flex items-center gap-2 text-sm text-muted">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading simulator…
                </span>
              </div>
            )}
            {day && (
              <div className="absolute left-2 top-2 z-10 rounded-md border border-line bg-panel/90 px-2.5 py-1.5 backdrop-blur-sm">
                <span className="font-display text-lg font-semibold tabular-nums text-ink">
                  {String(hour).padStart(2, "0")}:00
                </span>
                <span className="ml-2 text-[11px] tabular-nums text-muted">
                  {day.tOf(hour).toFixed(1)}°C
                </span>
                <div className="mt-0.5 text-[11px] tabular-nums text-muted">
                  {Math.round(day.nat[hour].q50).toLocaleString("en-PK")} MW demand ·{" "}
                  <span
                    className={
                      day.natShort[hour] > 0
                        ? "font-semibold text-[#B23A2E]"
                        : ""
                    }
                  >
                    {Math.round(day.natShort[hour]).toLocaleString("en-PK")} MW short
                  </span>
                </div>
              </div>
            )}
            {/* live top-10 districts at the current hour */}
            {topNow.length > 0 && (!narrow || sheet === "districts") && (
              <div
                className={
                  narrow
                    ? "absolute inset-x-0 bottom-0 z-30 max-h-[58%] overflow-y-auto rounded-t-xl border-t border-line bg-panel/95 px-3 py-3 backdrop-blur-sm"
                    : "absolute right-2 top-2 z-10 w-[200px] rounded-md border border-line bg-panel/90 px-2.5 py-2 backdrop-blur-sm"
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[9px] font-semibold uppercase tracking-wider text-faint">
                    Districts short · {String(hour).padStart(2, "0")}:00
                  </p>
                  {narrow && (
                    <button
                      onClick={() => setSheet(null)}
                      aria-label="Close districts panel"
                      className="flex h-9 w-9 items-center justify-center rounded-md text-faint"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <ul className="mt-1 space-y-0.5 text-[10px] tabular-nums">
                  {topNow.map((d) => (
                    <li key={d.pcode} className="flex justify-between gap-2">
                      <span className="truncate text-ink">
                        {d.name}
                        <span className="text-faint"> · {d.disco}</span>
                      </span>
                      <span className="whitespace-nowrap text-muted">
                        {Math.round(d.short[hour]).toLocaleString("en-PK")}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {/* legend */}
            {(!narrow || sheet === "legend") && (
              <div
                className={
                  narrow
                    ? "absolute inset-x-0 bottom-0 z-30 rounded-t-xl border-t border-line bg-panel/95 px-3 py-3 text-[9px] text-faint backdrop-blur-sm"
                    : "absolute bottom-2 right-2 z-10 rounded-md border border-line bg-panel/85 px-2 py-1.5 text-[9px] text-faint backdrop-blur-sm"
                }
              >
                <div className="flex items-end gap-0">
                  {SHORT_RAMP.map((c, i) => (
                    <div key={c} className="flex flex-col items-center">
                      <span className="h-2.5 w-7" style={{ backgroundColor: c }} />
                      <span className="mt-0.5 w-7 text-center tabular-nums">
                        {i === 0
                          ? "0"
                          : i < SHORT_RAMP.length - 1
                          ? `≤${DIST_BREAKS[i]}`
                          : `>${DIST_BREAKS[DIST_BREAKS.length - 1]}`}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="mt-0.5">district unserved MW · modelled</p>
              </div>
            )}

            {/* Phone-only handles for the two sheets. */}
            {narrow && sheet === null && (
              <div className="absolute bottom-2 right-2 z-20 flex gap-2">
                {/* Only offer the sheet when there is something in it: at cool
                    temperatures or off-peak hours no district falls short. */}
                {topNow.length > 0 && (
                  <button
                    onClick={() => setSheet("districts")}
                    className="min-h-[38px] rounded-full border border-line bg-panel/95 px-4 text-xs font-semibold text-fg backdrop-blur-sm"
                  >
                    Districts
                  </button>
                )}
                <button
                  onClick={() => setSheet("legend")}
                  className="min-h-[38px] rounded-full border border-line bg-panel/95 px-4 text-xs font-semibold text-fg backdrop-blur-sm"
                >
                  Key
                </button>
              </div>
            )}
            {narrow && sheet !== null && (
              <button
                aria-label="Close panel"
                onClick={() => setSheet(null)}
                className="absolute inset-0 z-20 cursor-default"
              />
            )}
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

          {sim && day && (
            <>
              <DayCurves day={day} hour={hour} onPick={setHour} />

            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* demand (with band) + shortfall curves across the 24 hours */
function DayCurves({
  day,
  hour,
  onPick,
}: {
  day: DayResult;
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
      <path d={band} fill="#D25920" fillOpacity={0.12} />
      <path d={shortArea} fill="#B23A2E" fillOpacity={0.28} />
      <path
        d={path((h) => day.nat[h].q50)}
        fill="none"
        stroke="#D25920"
        strokeWidth={1.4}
      />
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
        conformal band. This is a historical demonstration; the demand series
        ends Jun-2025. The simulator tab uses the separate lag-free model.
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
          note="target 80%, checked against reality"
        />
        <Metric
          value={`${Math.round(data.metrics.rmse_mw).toLocaleString("en-PK")} MW`}
          label="RMSE"
          note={`band ±${Math.round(
            data.metrics.mean_band_mw / 2
          ).toLocaleString("en-PK")} MW avg`}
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
          {data.top50.range_mw[0].toLocaleString("en-PK")}–
          {data.top50.range_mw[1].toLocaleString("en-PK")} MW, all September) the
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

function IntensityCard() {
  const [intensity, setIntensity] = useState<CarbonIntensity | null>(null);
  useEffect(() => {
    fetch("/data/carbon_intensity_fy25.json")
      .then((r) => (r.ok ? r.json() : null))
      .then(setIntensity)
      .catch(() => setIntensity(null));
  }, []);
  if (!intensity) return null;
  return (
    <div className="mt-4 rounded-lg border border-line bg-panel/60 p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-faint">
        Grid CO{"\u2082"} intensity by hour of day {"\u00b7"} FY2025 {"\u00b7"} g/kWh
      </p>
      <IntensityChart data={intensity} />
      <p className="mt-2 text-[10px] leading-snug text-faint">
        Nearly flat: the grid runs {Math.round(intensity.intensity[intensity.cleanest_hour] * 1000)}
        {"\u2013"}{Math.round(intensity.intensity[intensity.dirtiest_hour] * 1000)} g of CO
        {"\u2082"} per kWh across the day. Derived: measured hourly technology mix
        (NPCC) {"\u00d7"} monthly fuel mix (NEPRA FCA) {"\u00d7"} IPCC 2006 factors at
        SIR-2025 fleet efficiencies. Fuel switching within an evening is not
        visible to this method, so the true late-evening figure may sit higher.
      </p>
    </div>
  );
}

interface CarbonIntensity {
  label: string;
  hours: number[];
  intensity: number[];    // tCO2 per MWh
  dirtiest_hour: number;
  cleanest_hour: number;
  annual_mean: number;
}

/* 24-point single-series line. One hue (no legend needed for one series);
   only the dirtiest and cleanest hours are direct-labelled; native <title>
   tooltips per point. The y scale starts below the data rather than at
   zero - it is a line, not bars, and the subtitle states the flatness so
   the zoomed scale cannot oversell the variation. */
function IntensityChart({ data }: { data: CarbonIntensity }) {
  const W = 560, H = 150, PADL = 34, PADR = 10, PADT = 14, PADB = 20;
  const g = data.intensity.map((v) => v * 1000); // g/kWh
  const lo = Math.floor((Math.min(...g) - 4) / 10) * 10;
  const hi = Math.ceil((Math.max(...g) + 4) / 10) * 10;
  const x = (h: number) => PADL + (h / 23) * (W - PADL - PADR);
  const y = (v: number) => PADT + (1 - (v - lo) / (hi - lo)) * (H - PADT - PADB);
  const path = g.map((v, h) => `${h ? "L" : "M"}${x(h).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const marks = [
    { h: data.dirtiest_hour, anchor: "dirtiest" as const },
    { h: data.cleanest_hour, anchor: "cleanest" as const },
  ];
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="mt-2 w-full"
      role="img"
      aria-label={`Grid carbon intensity by hour, FY2025: between ${Math.round(
        Math.min(...g)
      )} and ${Math.round(Math.max(...g))} grams of CO2 per kWh, dirtiest at ${
        data.dirtiest_hour
      }:00, cleanest at ${data.cleanest_hour}:00`}
    >
      {[lo, (lo + hi) / 2, hi].map((v) => (
        <g key={v}>
          <line x1={PADL} x2={W - PADR} y1={y(v)} y2={y(v)}
                className="stroke-line" strokeWidth={0.5} />
          <text x={PADL - 4} y={y(v) + 3} textAnchor="end"
                className="fill-faint text-[9px] tabular-nums">{v}</text>
        </g>
      ))}
      {[0, 6, 12, 18, 23].map((h) => (
        <text key={h} x={x(h)} y={H - 6} textAnchor="middle"
              className="fill-faint text-[9px] tabular-nums">{`${h}:00`}</text>
      ))}
      <path d={path} fill="none" className="stroke-amber" strokeWidth={2}
            strokeLinejoin="round" strokeLinecap="round" />
      {g.map((v, h) => (
        <circle key={h} cx={x(h)} cy={y(v)} r={6} fill="transparent">
          <title>{`${h}:00 \u00b7 ${Math.round(v)} g CO\u2082/kWh`}</title>
        </circle>
      ))}
      {marks.map(({ h, anchor }) => (
        <g key={anchor}>
          <circle cx={x(h)} cy={y(g[h])} r={3} className="fill-amber" />
          <text x={x(h)} y={y(g[h]) - 6}
                textAnchor={h > 18 ? "end" : h < 4 ? "start" : "middle"}
                className="fill-muted text-[9px]">
            {`${anchor} ${h}:00 \u00b7 ${Math.round(g[h])}`}
          </text>
        </g>
      ))}
    </svg>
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
