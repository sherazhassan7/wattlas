"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import maplibregl from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

/* Demand view — district choropleth of FY2024-25 station peak MW
   (web/public/data/district_demand.json, aggregated from the spatial
   demand layer; quantile classes). Deliberately minimal: neutral base,
   demand is the only signal, light corridor overlay, thin boundaries. */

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

interface DistrictDemand {
  label: string;
  scale: string;
  breaks_mw: number[];
  districts: Record<
    string,
    { name: string; adm1: string; mw: number; n: number; cls: number }
  >;
}

export function DemandMap() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading"
  );
  const [breaks, setBreaks] = useState<number[]>([]);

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
        const [districts, demand, provinces, mask, corridors] =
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
        setBreaks(demand.breaks_mw);

        // colour every district by its quantile class (match on pcode)
        const expr: any[] = ["match", ["get", "adm2_pcode"]];
        for (const [pcode, d] of Object.entries(demand.districts)) {
          expr.push(pcode, RAMP[Math.min(d.cls, RAMP.length - 1)]);
        }
        expr.push(RAMP[0]);

        map.addSource("districts", { type: "geojson", data: districts });
        map.addSource("provinces", { type: "geojson", data: provinces });
        map.addSource("pk-mask", { type: "geojson", data: mask });
        map.addSource("corridors", { type: "geojson", data: corridors });

        map.addLayer({
          id: "district-fill",
          type: "fill",
          source: "districts",
          paint: { "fill-color": expr as any, "fill-opacity": 0.82 },
        });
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
            "line-opacity": 0.30,
            "line-width": 1.4,
          },
        });

        // hover: district name + MW
        const popup = new maplibregl.Popup({
          closeButton: false,
          closeOnClick: false,
          maxWidth: "240px",
        });
        map.on("mousemove", "district-fill", (e) => {
          const f = e.features?.[0];
          if (!f) return;
          const d = demand.districts[String(f.properties?.adm2_pcode)];
          if (!d) return;
          popup
            .setLngLat(e.lngLat)
            .setHTML(
              `<strong>${d.name}</strong> · ${d.adm1}<br/>` +
                (d.mw > 0
                  ? `${Math.round(d.mw).toLocaleString()} MW station peak ` +
                    `(${d.n} station${d.n === 1 ? "" : "s"})`
                  : "no recorded grid demand")
            )
            .addTo(map);
        });
        map.on("mouseleave", "district-fill", () => popup.remove());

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

  const legendLabels =
    breaks.length === 7
      ? ["0", `≤${fmt(breaks[0])}`, `≤${fmt(breaks[1])}`, `≤${fmt(breaks[2])}`,
         `≤${fmt(breaks[3])}`, `≤${fmt(breaks[4])}`, `≤${fmt(breaks[5])}`,
         `>${fmt(breaks[5])}`]
      : [];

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
            FY2024-25 station peaks, quantile scale
          </p>
        </div>
      )}
    </div>
  );
}

function fmt(v: number): string {
  return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v));
}
