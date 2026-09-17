"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { applyLabelLanguage } from "./basemap-labels";
import { useLocale } from "@/lib/i18n/locale-context";
import maplibregl from "maplibre-gl";

import { DISPUTED_FILL, addDisputedDepiction } from "./disputed-layer";
import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, X } from "lucide-react";
import { useIsNarrow } from "./use-narrow";

/* Demand view — district choropleth of MTLF station peak MW across the
   full forecast horizon (FY2024-25 .. FY2034-35). Year slider drives the
   fill through smooth paint transitions; the colour scale is FIXED
   (quantile classes anchored to FY2034-35) so growth reads as darkening,
   not as a rescaled map. Framed to Pakistan: fitted bounds, constrained
   zoom-out, soft dim outside the national boundary. */

const STYLE = "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";

/* Pakistan framing: fitted on entry, zoom-out constrained so the country
   never shrinks to a continental patch. */
const PK_BOUNDS: [[number, number], [number, number]] = [
  [60.5, 23.4],
  [78.0, 37.2],
];

/* Single-hue ember ramp, 8 steps (class 0 = lightest, never white). */
const RAMP = [
  "#FAF0E1", // 0 — no recorded demand
  "#F8E4C5",
  "#F5D3A3",
  "#F1BD7C",
  "#EBA056",
  "#E27E36",
  "#D25920",
  "#B23A2E", // 7 — top concentrations (Lahore, Karachi, ...)
];

interface DistrictSeries {
  name: string;
  adm1: string;
  disco: string | null;
  n: number;
  mw: number[]; // 11 values, FY2024-25 first
  cls: number[]; // fixed-scale class per year
}

interface DistrictDemand {
  label: string;
  note: string;
  scale: string;
  breaks_mw: number[];
  years: string[];
  national_mw: number[];
  disco_mw: Record<string, number[]>;
  districts: Record<string, DistrictSeries>;
}

interface DiscoRow {
  disco: string;
  zone: string;
  demand_2300_mw: number;
  avail_supply_mw: number;
  net_position_mw: number;
  unserved_mw: number;
}

interface DiscoBalance {
  label: string;
  scenario: string;
  national_demand_mw: number;
  integrity: { national_unserved_disco_mw: number };
  discos: DiscoRow[];
}

/* Temperature sweep (slider_sweep.json): national 23:00 demand vs
   demand-weighted temperature, anchored 29,201 MW @33°C; rows past the
   modelled frame are linear 377 MW/°C extrapolation (mode flag). */
interface SweepPoint {
  t: number;
  mw: number;
  lo_abs: number;
  hi_abs: number;
  mode: string;
}
interface Sweep {
  base_mw: number;
  ref_temp_c: number;
  slope_mwpc: number;
  points: SweepPoint[];
}

function sweepAt(sweep: Sweep, T: number) {
  const pts = sweep.points;
  const clamped = Math.min(Math.max(T, pts[0].t), pts[pts.length - 1].t);
  let i = pts.findIndex((p) => p.t >= clamped);
  if (i <= 0) i = 1;
  const a = pts[i - 1];
  const b = pts[i];
  const f = b.t === a.t ? 0 : (clamped - a.t) / (b.t - a.t);
  return {
    mw: a.mw + f * (b.mw - a.mw),
    lo: a.lo_abs + f * (b.lo_abs - a.lo_abs),
    hi: a.hi_abs + f * (b.hi_abs - a.hi_abs),
    extrapolated: (f > 0 ? b : a).mode !== "modelled",
  };
}

/* Shortfall ramp (FY25 evening 23:00). District-level buckets: each
   DISCO's unserved MW is allocated across its districts by base-year
   demand share (MODELLED allocation, labelled). */
const SHORT_RAMP = ["#EEF0ED", "#F6DFC8", "#EFAE82", "#DE6B44", "#B23A2E"];
const SHORT_BREAKS = [0, 25, 75, 200]; // MW unserved (district, allocated)

function shortCls(mw: number): number {
  if (mw <= 0.5) return 0;
  for (let i = 1; i < SHORT_BREAKS.length; i++)
    if (mw <= SHORT_BREAKS[i]) return i;
  return SHORT_RAMP.length - 1;
}

function shortfallExpr(
  demand: DistrictDemand,
  byDistrict: Record<string, number>
): any[] {
  const expr: any[] = ["match", ["get", "adm2_pcode"]];
  for (const pcode of Object.keys(demand.districts)) {
    expr.push(pcode, SHORT_RAMP[shortCls(byDistrict[pcode] ?? 0)]);
  }
  expr.push(SHORT_RAMP[0]);
  return expr;
}

function fillExpr(demand: DistrictDemand, yearIdx: number): any[] {
  const expr: any[] = ["match", ["get", "adm2_pcode"]];
  for (const [pcode, d] of Object.entries(demand.districts)) {
    expr.push(pcode, RAMP[Math.min(d.cls[yearIdx], RAMP.length - 1)]);
  }
  expr.push(RAMP[0]);
  return expr;
}

export function DemandMap() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const locale = useLocale();
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const mapRef = useRef<maplibregl.Map | null>(null);
  const yearRef = useRef(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading"
  );
  const [demand, setDemand] = useState<DistrictDemand | null>(null);
  const [yearIdx, setYearIdx] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  // Phone layout: the read-only panels stop floating over the map and become
  // sheets you pull up, so the map itself stays visible while you pan it.
  const narrow = useIsNarrow();
  const [sheet, setSheet] = useState<"numbers" | "legend" | null>(null);
  // "demand" = 11-year MTLF choropleth; "shortfall" = FY25 evening
  // unserved MW by DISCO (disco_balance.json), painted on districts.
  const [mode, setMode] = useState<"demand" | "shortfall">("demand");
  const modeRef = useRef(mode);
  const [balance, setBalance] = useState<DiscoBalance | null>(null);
  const balanceRef = useRef<DiscoBalance | null>(null);
  // temperature interaction (shortfall mode): national response curve
  // applied uniformly across DISCOs against their fixed base capability
  const [sweep, setSweep] = useState<Sweep | null>(null);
  const [tempC, setTempC] = useState(33);
  const shortRef = useRef<{
    tempC: number;
    byDisco: Record<string, number>;
    byDistrict: Record<string, number>;
  }>({ tempC: 33, byDisco: {}, byDistrict: {} });

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: STYLE,
      bounds: PK_BOUNDS,
      fitBoundsOptions: { padding: 28 },
      minZoom: 4.55, // can't drift out to continental scale
      maxBounds: [
        [54.0, 18.5],
        [84.5, 41.5],
      ],
      attributionControl: false,
    });
    mapRef.current = map;
    map.addControl(
      new maplibregl.AttributionControl({ compact: true }),
      "bottom-left"
    );
    map.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "top-right"
    );

    map.on("load", async () => {
      // basemap place labels follow the reader's language
      applyLabelLanguage(map, localeRef.current);
      try {
        const [districts, dem, provinces, mask, corridors, bal, sw, kashmir] =
          await Promise.all([
            fetch("/data/pk_districts_simplified.geojson").then((r) =>
              r.json()
            ),
            fetch("/data/district_demand.json").then(
              (r) => r.json() as Promise<DistrictDemand>
            ),
            fetch("/data/provinces.geojson").then((r) => r.json()),
            fetch("/data/pk_mask.geojson").then((r) => r.json()),
            fetch("/data/corridor_lines.geojson").then((r) => r.json()),
            fetch("/data/disco_balance.json")
              .then((r) => r.json() as Promise<DiscoBalance>)
              .catch(() => null),
            fetch("/data/slider_sweep.json")
              .then((r) => r.json() as Promise<Sweep>)
              .catch(() => null),
            fetch("/data/kashmir_region.geojson")
              .then((r) => r.json())
              .catch(() => null),
          ]);
        setDemand(dem);
        setBalance(bal);
        balanceRef.current = bal;
        setSweep(sw);

        map.addSource("districts", { type: "geojson", data: districts });
        map.addSource("provinces", { type: "geojson", data: provinces });
        map.addSource("pk-mask", { type: "geojson", data: mask });
        map.addSource("corridors", { type: "geojson", data: corridors });

        // moderate opacity so district colour and underlying geography
        // compose rather than the choropleth sitting on top like a sticker
        map.addLayer({
          id: "district-fill",
          type: "fill",
          source: "districts",
          paint: {
            "fill-color": fillExpr(dem, 0) as any,
            "fill-opacity": 0.72,
          },
        });
        // smooth crossfade when the year slider recolours the map
        // (transition props aren't in the layer paint typings)
        map.setPaintProperty(
          "district-fill",
          "fill-color-transition" as any,
          { duration: 450, delay: 0 }
        );
        // soft dim outside the country — surround stays readable context
        map.addLayer({
          id: "pk-mask",
          type: "fill",
          source: "pk-mask",
          paint: { "fill-color": "#E8E7E3", "fill-opacity": 0.55 },
        });
        /* Ladakh, ABOVE the mask. The mask's hole was cut for Pakistan and not
           for this, so underneath it the region would arrive dimmed. */
        addDisputedDepiction(map, kashmir, {
          fillColor: RAMP[0],
          fillOpacity: 0.72,
        });
        // soft district seams — light, slightly blurred, so the surface
        // reads as a flowing field instead of hard admin blocks
        map.addLayer({
          id: "district-bounds",
          type: "line",
          source: "districts",
          paint: {
            "line-color": "#FFFFFF",
            "line-opacity": 0.35,
            "line-width": 0.7,
            "line-blur": 1.4,
          },
        });
        map.addLayer({
          id: "province-bounds",
          type: "line",
          source: "provinces",
          paint: {
            "line-color": "#8A8275",
            "line-opacity": 0.5,
            "line-width": 1.1,
          },
        });
        // light backbone corridor overlay — the only other signal
        map.addLayer({
          id: "corridor-light",
          type: "line",
          source: "corridors",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": "#6B7280",
            "line-opacity": 0.3,
            "line-width": 1.4,
          },
        });

        // hover: name · MW @ selected year · DISCO · growth vs base
        const popup = new maplibregl.Popup({
          closeButton: false,
          closeOnClick: false,
          maxWidth: "260px",
        });
        map.on("mousemove", "district-fill", (e) => {
          const f = e.features?.[0];
          if (!f) return;
          const d = dem.districts[String(f.properties?.adm2_pcode)];
          if (!d) return;
          map.getCanvas().style.cursor = "pointer";
          if (modeRef.current === "shortfall") {
            const cur = shortRef.current;
            const pcode = String(f.properties?.adm2_pcode);
            const uDist = cur.byDistrict[pcode];
            const uDisco = d.disco != null ? cur.byDisco[d.disco] : undefined;
            popup
              .setLngLat(e.lngLat)
              .setHTML(
                `<strong>${d.name}</strong> · ${d.adm1}<br/>` +
                  (uDist != null && d.disco
                    ? `${Math.round(uDist).toLocaleString("en-PK")} MW unserved ` +
                      `here at ${cur.tempC.toFixed(1)}°C (FY25 evening peak)` +
                      `<br/>${d.disco} total: ${Math.round(
                        uDisco ?? 0
                      ).toLocaleString("en-PK")} MW`
                    : "no DISCO mapping, outside the balance")
              )
              .addTo(map);
            return;
          }
          const yi = yearRef.current;
          const mw = d.mw[yi];
          const base = d.mw[0];
          const growth =
            base > 0 && yi > 0
              ? ` · ${mw >= base ? "+" : ""}${(
                  ((mw - base) / base) * 100
                ).toFixed(0)}% vs FY2024-25`
              : "";
          popup
            .setLngLat(e.lngLat)
            .setHTML(
              `<strong>${d.name}</strong> · ${d.adm1}<br/>` +
                (mw > 0
                  ? `${Math.round(mw).toLocaleString("en-PK")} MW in ${
                      dem.years[yi]
                    }` +
                    (d.disco ? ` · ${d.disco}` : "") +
                    growth
                  : "no recorded grid demand")
            )
            .addTo(map);
        });
        map.on("mouseleave", "district-fill", () => {
          map.getCanvas().style.cursor = "";
          popup.remove();
        });
        map.on("click", "district-fill", (e) => {
          const f = e.features?.[0];
          if (!f) return;
          const pcode = String(f.properties?.adm2_pcode);
          const hit = dem.districts[pcode] ? pcode : null;
          setSelected(hit);
          // On a phone the district panel lives inside the Numbers sheet, so
          // tapping a district has to open it or the tap looks like a no-op.
          if (hit && window.matchMedia("(max-width: 639px)").matches)
            setSheet("numbers");
        });

        setStatus("ready");
      } catch (e) {
        console.error("[wattlas demand map]", e);
        setStatus("error");
      }
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Temperature model (shortfall mode): scale every DISCO's 23:00 demand
  // by the national response curve (uniform scaling = assumption), hold
  // its delivered capability at the base-case value (demand - unserved),
  // and re-derive the shortfall. At 33°C this reproduces the base
  // disco_balance exactly.
  const heat = useMemo(() => {
    if (!balance) return null;
    const s = sweep ? sweepAt(sweep, tempC) : null;
    const mult = s && sweep ? s.mw / sweep.base_mw : 1;
    const rows = balance.discos.map((x) => {
      const demandT = x.demand_2300_mw * mult;
      const capability = x.demand_2300_mw - x.unserved_mw;
      return {
        disco: x.disco,
        demand_mw: demandT,
        shortfall_mw: Math.max(0, demandT - capability),
      };
    });
    const byDisco = Object.fromEntries(
      rows.map((r) => [r.disco, r.shortfall_mw])
    );
    // MODELLED allocation: each DISCO's shortfall split across its
    // districts by base-year demand share
    const byDistrict: Record<string, number> = {};
    const topDistricts: {
      pcode: string;
      name: string;
      disco: string;
      mw: number;
    }[] = [];
    if (demand) {
      const discoBase: Record<string, number> = {};
      for (const d of Object.values(demand.districts)) {
        if (d.disco && d.mw[0] > 0)
          discoBase[d.disco] = (discoBase[d.disco] ?? 0) + d.mw[0];
      }
      for (const [pcode, d] of Object.entries(demand.districts)) {
        if (!d.disco || d.mw[0] <= 0) continue;
        const u = (byDisco[d.disco] ?? 0) * (d.mw[0] / discoBase[d.disco]);
        byDistrict[pcode] = u;
        if (u > 0.5)
          topDistricts.push({ pcode, name: d.name, disco: d.disco, mw: u });
      }
      topDistricts.sort((a, b) => b.mw - a.mw);
    }
    return {
      rows,
      byDisco,
      byDistrict,
      topDistricts: topDistricts.slice(0, 10),
      nationalDemand: rows.reduce((a, r) => a + r.demand_mw, 0),
      nationalShortfall: rows.reduce((a, r) => a + r.shortfall_mw, 0),
      bandLo: s && sweep ? (s.lo / s.mw) : 1,
      bandHi: s && sweep ? (s.hi / s.mw) : 1,
      extrapolated: s?.extrapolated ?? false,
    };
  }, [balance, sweep, tempC, demand]);

  // year slider / temp / mode switch -> recolour with transition
  useEffect(() => {
    yearRef.current = yearIdx;
    modeRef.current = mode;
    if (heat)
      shortRef.current = {
        tempC,
        byDisco: heat.byDisco,
        byDistrict: heat.byDistrict,
      };
    const map = mapRef.current;
    if (!map || !demand || !map.getLayer("district-fill")) return;
    if (map.getLayer(DISPUTED_FILL))
      map.setPaintProperty(
        DISPUTED_FILL,
        "fill-color",
        mode === "shortfall" ? SHORT_RAMP[0] : RAMP[0]
      );
    if (mode === "shortfall") {
      map.setPaintProperty(
        "district-fill",
        "fill-color",
        shortfallExpr(demand, heat?.byDistrict ?? {}) as any
      );
    } else {
      map.setPaintProperty(
        "district-fill",
        "fill-color",
        fillExpr(demand, yearIdx) as any
      );
    }
  }, [yearIdx, demand, mode, heat, tempC]);

  // live aggregates for the selected year
  const top5 = useMemo(() => {
    if (!demand) return [];
    return Object.values(demand.districts)
      .filter((d) => d.mw[yearIdx] > 0)
      .sort((a, b) => b.mw[yearIdx] - a.mw[yearIdx])
      .slice(0, 5);
  }, [demand, yearIdx]);

  const discoRows = useMemo(() => {
    if (!demand) return [];
    return Object.entries(demand.disco_mw)
      .map(([name, vs]) => ({ name, mw: vs[yearIdx] }))
      .sort((a, b) => b.mw - a.mw);
  }, [demand, yearIdx]);
  const discoMax = discoRows[0]?.mw ?? 1;

  const breaks = demand?.breaks_mw ?? [];
  const legendLabels =
    breaks.length === 7
      ? ["0", `≤${fmt(breaks[0])}`, `≤${fmt(breaks[1])}`, `≤${fmt(breaks[2])}`,
         `≤${fmt(breaks[3])}`, `≤${fmt(breaks[4])}`, `≤${fmt(breaks[5])}`,
         `>${fmt(breaks[5])}`]
      : [];
  const sel = selected && demand ? demand.districts[selected] : null;
  const growMw = demand
    ? demand.national_mw[yearIdx] - demand.national_mw[0]
    : 0;
  const growPct = demand
    ? (growMw / demand.national_mw[0]) * 100
    : 0;

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />
      {status === "loading" && (
        <div className="absolute inset-0 grid place-items-center bg-panel/40">
          <span className="flex items-center gap-2 text-sm text-muted">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading demand…
          </span>
        </div>
      )}

      {/* Map mode switch. On a phone it is lifted out of the numbers panel and
          pinned under the console's view tabs, so switching between demand and
          shortfall never requires opening a sheet first. */}
      {demand && balance && (
        <div
          className={
            narrow
              // right-14 keeps it clear of MapLibre's top-right zoom control
              ? "absolute left-3 right-14 top-[3.25rem] z-20 flex rounded-lg border border-line bg-panel/95 p-0.5 backdrop-blur-sm"
              : "absolute left-3 top-3 z-20 flex w-[276px] rounded-lg border border-line bg-panel/90 p-0.5 backdrop-blur-sm"
          }
        >
          {(["demand", "shortfall"] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              aria-pressed={mode === m}
              className={`flex-1 rounded-md px-2 text-[11px] font-medium ${
                narrow ? "min-h-[38px]" : "py-1"
              } ${
                mode === m
                  ? "bg-amber-600/15 text-ink"
                  : "text-muted hover:text-ink"
              }`}
            >
              {m === "demand" ? "Demand by year" : "FY25 shortfall"}
            </button>
          ))}
        </div>
      )}

      {/* Numbers: national totals that move with the slider, then the panel for
          whichever district was tapped. Floats top-left on a desktop map; on a
          phone it is a sheet that slides up from the bottom edge. */}
      {demand && (!narrow || sheet === "numbers") && (
        <div
          className={
            narrow
              ? "absolute inset-x-0 bottom-0 z-30 flex max-h-[62%] flex-col gap-2 overflow-y-auto rounded-t-xl border-t border-line bg-panel/95 p-3 backdrop-blur-sm"
              : balance
              ? "absolute left-3 top-14 z-10 flex max-h-[calc(100%-100px)] w-[276px] flex-col gap-2 overflow-y-auto"
              : "absolute left-3 top-3 z-10 flex max-h-[calc(100%-88px)] w-[276px] flex-col gap-2 overflow-y-auto"
          }
        >
          {narrow && (
            <button
              onClick={() => setSheet(null)}
              className="flex min-h-[38px] items-center justify-center gap-1.5 self-end rounded-md px-3 text-xs font-semibold text-muted"
            >
              <X className="h-4 w-4" />
              Close
            </button>
          )}

          {mode === "shortfall" && balance && heat && (
            <div className="rounded-lg border border-line bg-panel/90 px-3.5 py-3 backdrop-blur-sm">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
                FY25 evening peak · 23:00 ·{" "}
                <span className="tabular-nums">{tempC.toFixed(1)}°C</span>
                {heat.extrapolated && (
                  <span className="ml-1 normal-case italic text-amber-700/80">
                    extrapolated
                  </span>
                )}
              </p>
              <p className="mt-1 text-xs text-muted">
                National demand{" "}
                <span className="font-semibold tabular-nums text-ink">
                  {Math.round(heat.nationalDemand).toLocaleString("en-PK")} MW
                </span>
                {sweep && (
                  <span className="tabular-nums text-faint">
                    {" "}
                    ({Math.round(
                      heat.nationalDemand * heat.bandLo
                    ).toLocaleString("en-PK")}
                    –
                    {Math.round(
                      heat.nationalDemand * heat.bandHi
                    ).toLocaleString("en-PK")}
                    )
                  </span>
                )}
              </p>
              <p className="mt-0.5 text-xs text-muted">
                National shortfall{" "}
                <span className="font-semibold tabular-nums text-[#B23A2E]">
                  {Math.round(heat.nationalShortfall).toLocaleString("en-PK")} MW
                </span>
              </p>
              <p className="mt-2 text-[10px] font-semibold uppercase tracking-wider text-faint">
                DISCOs in deficit
              </p>
              <ul className="mt-1 space-y-1">
                {heat.rows
                  .filter((x) => x.shortfall_mw > 0.5)
                  .sort((a, b) => b.shortfall_mw - a.shortfall_mw)
                  .map((x, _, arr) => (
                    <li key={x.disco} className="text-[11px] tabular-nums">
                      <div className="flex justify-between">
                        <span className="text-ink">{x.disco}</span>
                        <span className="text-muted">
                          {Math.round(x.shortfall_mw).toLocaleString("en-PK")} MW
                        </span>
                      </div>
                      <div className="mt-0.5 h-1 rounded bg-line/50">
                        <div
                          className="h-1 rounded bg-[#B23A2E]"
                          style={{
                            width: `${
                              (x.shortfall_mw / arr[0].shortfall_mw) * 100
                            }%`,
                          }}
                        />
                      </div>
                    </li>
                  ))}
                {heat.rows.every((x) => x.shortfall_mw <= 0.5) && (
                  <li className="text-[11px] text-muted">
                    none at this temperature
                  </li>
                )}
              </ul>
              {heat.topDistricts.length > 0 && (
                <>
                  <p className="mt-2 text-[10px] font-semibold uppercase tracking-wider text-faint">
                    Top districts
                  </p>
                  <ul className="mt-1 space-y-0.5">
                    {heat.topDistricts.map((d, i) => (
                      <li
                        key={d.pcode}
                        className="flex justify-between gap-2 text-[11px] tabular-nums"
                      >
                        <span className="truncate text-ink">
                          {i + 1}. {d.name}
                          <span className="text-faint"> · {d.disco}</span>
                        </span>
                        <span className="whitespace-nowrap text-muted">
                          {Math.round(d.mw).toLocaleString("en-PK")} MW
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <p className="mt-2 text-[9px] leading-snug text-faint">
                National temperature response applied against each
                DISCO&apos;s base delivered capability.
              </p>
            </div>
          )}

          {mode === "demand" && (
          <div className="rounded-lg border border-line bg-panel/90 px-3.5 py-3 backdrop-blur-sm">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
              National trajectory · MW
            </p>
            <Sparkline
              values={demand.national_mw}
              activeIdx={yearIdx}
              onPick={setYearIdx}
            />
            <p className="mt-1 text-xs tabular-nums text-muted">
              {yearIdx > 0 ? (
                <>
                  <span className="font-semibold text-ink">
                    +{Math.round(growMw).toLocaleString("en-PK")} MW
                  </span>{" "}
                  · +{growPct.toFixed(1)}% above FY2024-25
                </>
              ) : (
                <>FY2024-25 base year</>
              )}
            </p>

            <p className="mt-3 text-[10px] font-semibold uppercase tracking-wider text-faint">
              Top districts · {demand.years[yearIdx]}
            </p>
            <ul className="mt-1 space-y-0.5">
              {top5.map((d, i) => (
                <li
                  key={d.name}
                  className="flex justify-between text-xs tabular-nums"
                >
                  <span className="text-ink">
                    {i + 1}. {d.name}
                  </span>
                  <span className="text-muted">
                    {Math.round(d.mw[yearIdx]).toLocaleString("en-PK")} MW
                  </span>
                </li>
              ))}
            </ul>

            <p className="mt-3 text-[10px] font-semibold uppercase tracking-wider text-faint">
              By DISCO · {demand.years[yearIdx]}
            </p>
            <ul className="mt-1 space-y-1">
              {discoRows.map((d) => (
                <li key={d.name} className="text-[11px] tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-ink">{d.name}</span>
                    <span className="text-muted">
                      {Math.round(d.mw).toLocaleString("en-PK")}
                    </span>
                  </div>
                  <div className="mt-0.5 h-1 rounded bg-line/50">
                    <div
                      className="h-1 rounded bg-[#E27E36]"
                      style={{ width: `${(d.mw / discoMax) * 100}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </div>
          )}

          {/* click panel: 11-year series sparkline */}
          {sel && (
            <div className="rounded-lg border border-line bg-panel/95 px-3.5 py-3 backdrop-blur-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-ink">{sel.name}</p>
                  <p className="text-[11px] text-muted">
                    {sel.adm1}
                    {sel.disco ? ` · ${sel.disco}` : ""}
                    {sel.n > 0
                      ? ` · ${sel.n} station${sel.n === 1 ? "" : "s"}`
                      : ""}
                  </p>
                </div>
                <button
                  onClick={() => setSelected(null)}
                  aria-label="Close district panel"
                  className="rounded p-0.5 text-faint hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              {sel.mw[0] > 0 || sel.mw[sel.mw.length - 1] > 0 ? (
                <>
                  <Sparkline
                    values={sel.mw}
                    activeIdx={yearIdx}
                    onPick={setYearIdx}
                  />
                  <div className="mt-1 flex justify-between text-[10px] tabular-nums text-faint">
                    <span>
                      {Math.round(sel.mw[0]).toLocaleString("en-PK")} MW ·{" "}
                      {demand.years[0]}
                    </span>
                    <span>
                      {Math.round(
                        sel.mw[sel.mw.length - 1]
                      ).toLocaleString("en-PK")}{" "}
                      MW · {demand.years[demand.years.length - 1]}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs tabular-nums text-muted">
                    {Math.round(sel.mw[yearIdx]).toLocaleString("en-PK")} MW in{" "}
                    {demand.years[yearIdx]}
                    {sel.mw[0] > 0 && (
                      <>
                        {" "}
                        · {sel.mw[yearIdx] >= sel.mw[0] ? "+" : ""}
                        {(
                          ((sel.mw[yearIdx] - sel.mw[0]) / sel.mw[0]) *
                          100
                        ).toFixed(0)}
                        % vs base
                      </>
                    )}
                  </p>
                </>
              ) : (
                <p className="mt-2 text-xs text-muted">
                  No recorded grid demand in this district.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* temperature slider (shortfall mode): drag the heat up, watch
          regions fall short. 33°C = measured FY25 evening reference;
          past 33°C the curve is linear 377 MW/°C (extrapolated regime,
          amber-tinted track segment + italic tag, band widens). */}
      {demand && mode === "shortfall" && balance && sweep && heat && !(narrow && sheet) && (
        <div className="absolute bottom-3 left-3 right-3 z-10 rounded-lg border border-line bg-panel/90 px-4 py-3 backdrop-blur-sm sm:left-1/2 sm:right-auto sm:w-[360px] sm:-translate-x-1/2">
          <div className="flex items-baseline justify-between">
            <span className="text-lg font-semibold tabular-nums text-ink">
              {tempC.toFixed(1)}°C
              {heat.extrapolated && (
                <span className="ml-1.5 align-middle text-[10px] font-normal italic text-amber-700/80">
                  extrapolated · 377 MW/°C
                </span>
              )}
            </span>
            <span className="text-sm tabular-nums text-muted">
              {Math.round(heat.nationalShortfall).toLocaleString("en-PK")} MW short
            </span>
          </div>
          <div className="relative mt-2">
            {/* extrapolated regime cue on the track (33°C -> 48°C) */}
            <div
              className="pointer-events-none absolute top-1/2 h-1 -translate-y-1/2 rounded-r bg-amber-600/25"
              style={{
                left: `${((33 - 20) / (48 - 20)) * 100}%`,
                right: 0,
              }}
            />
            <input
              type="range"
              min={20}
              max={48}
              step={0.5}
              value={tempC}
              onChange={(e) => setTempC(Number(e.target.value))}
              aria-label="Temperature (demand-weighted national)"
              className="relative w-full accent-amber-600"
            />
          </div>
          <div className="mt-0.5 flex justify-between text-[9px] tabular-nums text-faint">
            <span>20°C</span>
            <span>33°C · measured reference</span>
            <span>48°C</span>
          </div>
        </div>
      )}

      {/* year slider + prominent year / national total */}
      {/* A sheet takes the bottom of the map, so the slider stands down while
          one is open rather than poking out from under it. */}
      {demand && mode === "demand" && !(narrow && sheet) && (
        <div className="absolute bottom-3 left-3 right-3 z-10 rounded-lg border border-line bg-panel/90 px-4 py-3 backdrop-blur-sm sm:left-1/2 sm:right-auto sm:w-[340px] sm:-translate-x-1/2">
          <div className="flex items-baseline justify-between">
            <span className="text-lg font-semibold tabular-nums text-ink">
              {demand.years[yearIdx]}
            </span>
            <span className="text-sm tabular-nums text-muted">
              {demand.national_mw[yearIdx].toLocaleString("en-PK")} MW national
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={demand.years.length - 1}
            step={1}
            value={yearIdx}
            onChange={(e) => setYearIdx(Number(e.target.value))}
            aria-label="Forecast year"
            className="mt-2 w-full accent-amber-600"
          />
          <div className="mt-0.5 flex justify-between text-[9px] tabular-nums text-faint">
            <span>{demand.years[0]}</span>
            <span>{demand.years[demand.years.length - 1]}</span>
          </div>
        </div>
      )}

      {/* legend — shortfall variant. Corner of the map on desktop; behind the
          "Legend" chip on a phone, where the corner is taken by the slider. */}
      {mode === "shortfall" && (!narrow || sheet === "legend") && (
        <div
          className={
            narrow
              ? "absolute inset-x-0 bottom-0 z-30 rounded-t-xl border-t border-line bg-panel/95 px-3 py-3 backdrop-blur-sm"
              : "absolute bottom-3 right-3 z-10 rounded-lg border border-line bg-panel/85 px-3 py-2.5 backdrop-blur-sm"
          }
        >
          <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
            District unserved · MW
          </p>
          <div className="mt-1.5 flex items-end gap-0">
            {SHORT_RAMP.map((c, i) => (
              <div key={c} className="flex flex-col items-center">
                <span
                  className="h-3 w-9"
                  style={{
                    backgroundColor: c,
                    borderRadius:
                      i === 0 ? "3px 0 0 3px"
                      : i === SHORT_RAMP.length - 1 ? "0 3px 3px 0" : 0,
                  }}
                />
                <span className="mt-0.5 w-9 text-center text-[8.5px] tabular-nums text-faint">
                  {i === 0
                    ? "0"
                    : i < SHORT_RAMP.length - 1
                    ? `≤${SHORT_BREAKS[i]}`
                    : `>${SHORT_BREAKS[SHORT_BREAKS.length - 1]}`}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-1 text-[9px] text-faint">
            FY25 evening peak · modelled allocation by demand share
          </p>
        </div>
      )}

      {/* legend */}
      {mode === "demand" && legendLabels.length > 0 && (!narrow || sheet === "legend") && (
        <div
          className={
            narrow
              ? "absolute inset-x-0 bottom-0 z-30 rounded-t-xl border-t border-line bg-panel/95 px-3 py-3 backdrop-blur-sm"
              : "absolute bottom-3 right-3 z-10 rounded-lg border border-line bg-panel/85 px-3 py-2.5 backdrop-blur-sm"
          }
        >
          <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
            District demand · MW
          </p>
          <div className="mt-1.5 flex items-end gap-0">
            {RAMP.map((c, i) => (
              <div key={c} className="flex flex-col items-center">
                <span
                  className="h-3 w-7"
                  style={{
                    backgroundColor: c,
                    borderRadius:
                      i === 0 ? "3px 0 0 3px"
                      : i === RAMP.length - 1 ? "0 3px 3px 0" : 0,
                  }}
                />
                <span className="mt-0.5 w-7 text-center text-[8.5px] tabular-nums text-faint">
                  {legendLabels[i]}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-1 text-[9px] text-faint">
            MTLF station peaks · fixed scale anchored FY2034-35
          </p>
        </div>
      )}

      {/* Phone-only handles for the two sheets. Sit above the slider so nothing
          stacks, and vanish while a sheet is open. */}
      {narrow && demand && sheet === null && (
        <div className="absolute bottom-[7.5rem] left-3 z-20 flex gap-2">
          <button
            onClick={() => setSheet("numbers")}
            className="min-h-[38px] rounded-full border border-line bg-panel/95 px-4 text-xs font-semibold text-fg backdrop-blur-sm"
          >
            Numbers
          </button>
          <button
            onClick={() => setSheet("legend")}
            className="min-h-[38px] rounded-full border border-line bg-panel/95 px-4 text-xs font-semibold text-fg backdrop-blur-sm"
          >
            Legend
          </button>
        </div>
      )}

      {/* Tapping the map while a sheet is open dismisses it. */}
      {narrow && sheet !== null && (
        <button
          aria-label="Close panel"
          onClick={() => setSheet(null)}
          className="absolute inset-0 z-20 cursor-default"
        />
      )}
    </div>
  );
}

/* Minimal inline sparkline; dot marks the slider year, clicking a point
   jumps the slider there. */
function Sparkline({
  values,
  activeIdx,
  onPick,
}: {
  values: number[];
  activeIdx: number;
  onPick: (i: number) => void;
}) {
  const W = 240;
  const H = 56;
  const PAD = 6;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const x = (i: number) =>
    PAD + (i / (values.length - 1)) * (W - 2 * PAD);
  const y = (v: number) => H - PAD - ((v - lo) / span) * (H - 2 * PAD);
  const pts = values.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="mt-2 h-14 w-full"
      role="img"
      aria-label="Demand by forecast year"
    >
      <polyline
        points={pts}
        fill="none"
        stroke="#D25920"
        strokeWidth={1.8}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {values.map((v, i) => (
        <circle
          key={i}
          cx={x(i)}
          cy={y(v)}
          r={i === activeIdx ? 3.4 : 2}
          fill={i === activeIdx ? "#B23A2E" : "#EBA056"}
          className="cursor-pointer"
          onClick={() => onPick(i)}
        />
      ))}
    </svg>
  );
}

function fmt(v: number): string {
  return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v));
}
