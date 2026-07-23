"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import maplibregl from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { Loader2, X } from "lucide-react";

/* Demand view — district choropleth of MTLF station peak MW across the
   full forecast horizon (FY2024-25 .. FY2034-35). Year slider drives the
   fill through smooth paint transitions; the colour scale is FIXED
   (quantile classes anchored to FY2034-35) so growth reads as darkening,
   not as a rescaled map. Deliberately minimal otherwise: neutral base,
   light corridor overlay, thin boundaries. */

const STYLE = "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";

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
  districts: Record<string, DistrictSeries>;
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
  const mapRef = useRef<maplibregl.Map | null>(null);
  const yearRef = useRef(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading"
  );
  const [demand, setDemand] = useState<DistrictDemand | null>(null);
  const [yearIdx, setYearIdx] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: STYLE,
      center: [69.3, 30.4],
      zoom: 4.4,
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
      try {
        const [districts, dem, provinces, mask, corridors] =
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
          ]);
        setDemand(dem);

        map.addSource("districts", { type: "geojson", data: districts });
        map.addSource("provinces", { type: "geojson", data: provinces });
        map.addSource("pk-mask", { type: "geojson", data: mask });
        map.addSource("corridors", { type: "geojson", data: corridors });

        map.addLayer({
          id: "district-fill",
          type: "fill",
          source: "districts",
          paint: {
            "fill-color": fillExpr(dem, 0) as any,
            "fill-opacity": 0.82,
          },
        });
        // smooth crossfade when the year slider recolours the map
        // (transition props aren't in the layer paint typings)
        map.setPaintProperty(
          "district-fill",
          "fill-color-transition" as any,
          { duration: 450, delay: 0 }
        );
        // focus dim outside the country = defined national outline
        map.addLayer({
          id: "pk-mask",
          type: "fill",
          source: "pk-mask",
          paint: { "fill-color": "#eceded", "fill-opacity": 0.92 },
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
                  ? `${Math.round(mw).toLocaleString()} MW in ${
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
          setSelected(dem.districts[pcode] ? pcode : null);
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

  // year slider -> recolour with transition
  useEffect(() => {
    yearRef.current = yearIdx;
    const map = mapRef.current;
    if (!map || !demand || !map.getLayer("district-fill")) return;
    map.setPaintProperty(
      "district-fill",
      "fill-color",
      fillExpr(demand, yearIdx) as any
    );
  }, [yearIdx, demand]);

  const breaks = demand?.breaks_mw ?? [];
  const legendLabels =
    breaks.length === 7
      ? ["0", `≤${fmt(breaks[0])}`, `≤${fmt(breaks[1])}`, `≤${fmt(breaks[2])}`,
         `≤${fmt(breaks[3])}`, `≤${fmt(breaks[4])}`, `≤${fmt(breaks[5])}`,
         `>${fmt(breaks[5])}`]
      : [];
  const sel = selected && demand ? demand.districts[selected] : null;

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

      {/* year slider + prominent year / national total */}
      {demand && (
        <div className="absolute bottom-3 left-1/2 z-10 w-[340px] -translate-x-1/2 rounded-lg border border-line bg-panel/90 px-4 py-3 backdrop-blur-sm">
          <div className="flex items-baseline justify-between">
            <span className="text-lg font-semibold tabular-nums text-ink">
              {demand.years[yearIdx]}
            </span>
            <span className="text-sm tabular-nums text-muted">
              {demand.national_mw[yearIdx].toLocaleString()} MW national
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

      {/* click panel: 11-year series sparkline */}
      {sel && demand && (
        <div className="absolute left-3 top-3 z-10 w-[268px] rounded-lg border border-line bg-panel/95 px-3.5 py-3 backdrop-blur-sm">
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
                  {Math.round(sel.mw[0]).toLocaleString()} MW ·{" "}
                  {demand.years[0]}
                </span>
                <span>
                  {Math.round(sel.mw[sel.mw.length - 1]).toLocaleString()} MW ·{" "}
                  {demand.years[demand.years.length - 1]}
                </span>
              </div>
              <p className="mt-1.5 text-xs tabular-nums text-muted">
                {Math.round(sel.mw[yearIdx]).toLocaleString()} MW in{" "}
                {demand.years[yearIdx]}
                {sel.mw[0] > 0 && (
                  <>
                    {" "}
                    ·{" "}
                    {sel.mw[yearIdx] >= sel.mw[0] ? "+" : ""}
                    {(((sel.mw[yearIdx] - sel.mw[0]) / sel.mw[0]) * 100).toFixed(
                      0
                    )}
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

      {/* legend */}
      {legendLabels.length > 0 && (
        <div className="absolute bottom-3 right-3 z-10 rounded-lg border border-line bg-panel/85 px-3 py-2.5 backdrop-blur-sm">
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
