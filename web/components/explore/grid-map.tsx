"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { applyLabelLanguage } from "./basemap-labels";
import maplibregl from "maplibre-gl";

import { addDisputedDepiction } from "./disputed-layer";
import { useEffect, useRef, useState } from "react";
import { Loader2, AlertTriangle, Search, X } from "lucide-react";
import { featureName, searchTerms } from "@/lib/i18n/feature-names";

/* Free CARTO light basemap - no API token required */
const STYLE = "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";

export type Selection =
  | {
      kind: "plant";
      name: string;
      fuel: string;
      capacity_mw: number | null;
      lon: number;
      lat: number;
    }
  | {
      kind: "line";
      voltage: string;
      name?: string;
      status?: string;
      source: string;
      /* PSS/E attachment (Stage 2) - present only on matched routes */
      elecStatus?: string;
      fromName?: string;
      toName?: string;
      circuits?: number;
      circuitsInService?: number;
      ratePerCkt?: string;
      rateTotalMva?: number;
      rateSource?: string;
      matchNote?: string;
    }
  | {
      kind: "substation";
      name: string;
      voltage_kv: number | null;
      status: string;
      lon: number;
      lat: number;
      /* PSS/E attachment (Stage 2) - present only on matched stations */
      elecStatus?: string;
      matchConfidence?: string;
      psseBus?: number;
      psseBusName?: string;
      psseKv?: number;
      transformerMva?: number;
      transformerMvaInstalled?: number;
      genMw?: number;
      genMwInstalled?: number;
      kvSource?: string;
      transformerSource?: string;
      genSource?: string;
    }
  | {
      kind: "corridor";
      corridor: string;
      lineName: string;
      hvdc: boolean;
      requiredMw?: number;
      capacityMva?: number;
      utilization?: number;
      geometrySource: string;
      /* N-1 single-corridor loss (zonal energy-balance adequacy) */
      n1Status?: "absorbed" | "critical";
      n1BaseFlowMw?: number;
      n1StrandedTotalMw?: number;
      n1StrandedByZone?: Record<string, number>;
    }
  | {
      kind: "province";
      zone: string;
      availMw?: number;
      demandMw?: number;
      balanceMw?: number;
      transferMw?: number;
      deliveredMw?: number;
    }
  | null;

/** Per-corridor stress numbers (zonal estimate - see corridor_model label). */
export interface CorridorStress {
  corridor: string;
  kind: string;
  required_mw: number;
  capacity: number;
  utilization: number;
}

/** Per-zone balance for province shading (engine values, ICT in Punjab). */
export interface ZoneShade {
  zone: string;
  avail_mw: number;
  demand_mw: number;
  balance_mw: number;
  transfer_mw: number;
  delivered_balance_mw: number;
}

/** Damage mode: while a flood, drought or heatwave result is showing, the
    map shows damage and never surplus. The green balance shading stands
    down, districts colour light-to-dark red by MW lost (cut off plus still
    short, derived allocation), and a flood run additionally shows the 2022
    water with the flooded stations and knocked-out plants in red. Clearing
    the result restores the normal map. */
export interface DamageOverlay {
  flood: boolean;
  districtLossMw: Record<string, number>;
  maxLossMw: number;
  /** flooded NTDC grid station names (ntdc_substations.geojson) */
  floodSubs: string[];
  /** flooded demand-station names (stations.geojson) */
  floodDemandStations: string[];
  /** plants the water takes offline or derates (estimated) */
  outPlants: {
    name: string | null;
    fuel: string;
    capacity_mw: number;
    lat: number;
    lon: number;
    impact: string;
  }[];
}

interface Props {
  layers: Record<string, boolean>;
  onSelect: (s: Selection) => void;
  corridors?: CorridorStress[] | null;
  zones?: ZoneShade[] | null;
  damage?: DamageOverlay | null;
}

/* Fuel → colour. Tuned to sit in Wattlas's warm "paper" register: renewables
   keep the brand amber/teal, fossil fuels are muted and earthy so nothing
   fights the basemap.
   Typed loosely - MapLibre's expression types are very strict and these are
   valid runtime expressions. */
/* eslint-disable @typescript-eslint/no-explicit-any */
const FUEL_COLOR: any = [
  "match",
  ["get", "fuel"],
  "solar", "#E8A13C",
  "hydro", "#3E7CA8",
  "wind", "#2E9E8B",
  "gas", "#D9772E",
  "oil", "#8A8275",
  "coal", "#4A4640",
  "nuclear", "#7E57A6",
  /* other */ "#A99A7C",
];

/* Marker sizing: roughly half the old radii, and capacity scaling CAPS at
   ~8px core / 15px halo so no single plant dominates and dense clusters
   (Karachi, northern KPK) stay readable above the demand heat field. */
const CORE_RADIUS: any = [
  "interpolate", ["linear"], ["coalesce", ["get", "capacity_mw"], 0],
  0, 1.6, 100, 3, 500, 5, 1500, 7, 3500, 8,
];

const GLOW_RADIUS: any = [
  "interpolate", ["linear"], ["coalesce", ["get", "capacity_mw"], 0],
  0, 4, 100, 7, 500, 10, 1500, 13, 3500, 15,
];

const lineWidth = (w: number): any => [
  "interpolate", ["linear"], ["zoom"], 4, w * 0.6, 8, w * 1.9,
];

/* Luminous gold "current" that runs along the backbone - directly the brand
   amber-light, so the map's motion reads as Wattlas energy. The 220 kV tier
   gets a warmer, dimmer current so the two arteries read as a hierarchy. */
const FLOW_COLOR = "#FFE3A8";
const FLOW_COLOR_220 = "#F2C879";

/* Voltage → colour. A warm heat-scale anchored to the brand: the 220 kV tier
   is the Wattlas amber itself, the rest are muted so the palette feels designed
   rather than a rainbow. */
type LineDef = { id: string; voltage: string; color: string; width: number };
const LINE_DEFS: LineDef[] = [
  { id: "line-unknown", voltage: "unknown", color: "#B6AE9C", width: 0.6 },
  { id: "line-66", voltage: "66 kV", color: "#6F8F6A", width: 0.8 },
  { id: "line-132", voltage: "132 kV", color: "#5E7C8E", width: 1.0 },
  { id: "line-220", voltage: "220 kV", color: "#C47E25", width: 1.5 },
  { id: "line-500", voltage: "500 kV", color: "#B23A2E", width: 2.2 },
];

/* NTDC GIS (permissioned) - the PRIMARY transmission layers. Real geolocated
   grid: existing routes solid, ongoing/future dashed; 765 kV is planned-only. */
const NTDC_SOURCE_LABEL = "NTDC GIS (permissioned)";
const NTDC_500 = "#B23A2E";
const NTDC_220 = "#C47E25";
const NTDC_765 = "#8A4FA8";
const NTDC_VOLT_COLOR: any = [
  "match", ["get", "voltage_kv"],
  765, NTDC_765,
  500, NTDC_500,
  220, NTDC_220,
  /* other */ "#B6AE9C",
];
const SUB_COLOR = "#46586A";

/* Corridor stress buckets: required transfer vs rated capacity.
   <60% headroom, 60–90% tight, >=90% at/over. Zonal estimate - the layer
   caption carries the full honesty label. */
const CORRIDOR_GREEN = "#2E9E8B";
const CORRIDOR_AMBER = "#E8A13C";
const CORRIDOR_RED = "#B23A2E";
const CORRIDOR_GRAY = "#B6AE9C";

function corridorColor(util: number): string {
  if (util >= 0.9) return CORRIDOR_RED;
  if (util >= 0.6) return CORRIDOR_AMBER;
  return CORRIDOR_GREEN;
}

/* Province shading: deficit provinces on a red ramp scaled by the DELIVERED
   deficit (after transfers - what actually goes unserved); provinces with no
   residual deficit on a light green ramp scaled by their pre-transfer
   surplus (the pool drains exporters to delivered = 0 by construction).
   2,500 MW saturates the ramp. Fill alpha is baked in so the basemap and
   line layers stay readable above. */
function zoneFill(z: ZoneShade): string {
  const d = z.delivered_balance_mw;
  if (d < -1) {
    const t = Math.min(1, Math.abs(d) / 2500);
    return `rgba(178, 58, 46, ${(0.1 + 0.38 * t).toFixed(3)})`;
  }
  const s = Math.min(1, Math.max(0, z.balance_mw) / 2500);
  return `rgba(46, 158, 139, ${(0.06 + 0.2 * s).toFixed(3)})`;
}

export function GridMap({ layers, onSelect, corridors, zones, damage }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const loadedRef = useRef(false);
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const corridorsRef = useRef<Map<string, CorridorStress>>(new Map());
  const corridorsPropRef = useRef<CorridorStress[] | null | undefined>(corridors);
  corridorsPropRef.current = corridors;
  const zonesRef = useRef<Map<string, ZoneShade>>(new Map());
  const zonesPropRef = useRef<ZoneShade[] | null | undefined>(zones);
  zonesPropRef.current = zones;
  const damagePropRef = useRef<DamageOverlay | null | undefined>(damage);
  damagePropRef.current = damage;
  const mvLoadedRef = useRef(false);
  const mvLoadingRef = useRef(false);
  // N-1 contingency results (corridor_n1.json) - read by the corridor
  // click handler; loaded once with the other static payloads.
  const n1Ref = useRef<any>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  /* Search over named point features. Both datasets are already loaded in
     this component, so the index is built where the data lands rather than
     fetched a second time upstream. */
  type SearchHit = {
    kind: "plant" | "substation";
    name: string;
    sub: string;
    lon: number;
    lat: number;
    raw: Record<string, unknown>;
  };
  const searchIndexRef = useRef<SearchHit[]>([]);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [activeHit, setActiveHit] = useState(0);

  /** Fly to a search result and open its panel - same payload a click makes. */
  function gotoHit(h: SearchHit) {
    const map = mapRef.current;
    if (map) map.flyTo({ center: [h.lon, h.lat], zoom: 10.5, speed: 1.4 });
    if (h.kind === "plant") {
      onSelect({
        kind: "plant",
        name: String(h.raw.name),
        fuel: String(h.raw.fuel),
        capacity_mw: h.raw.capacity_mw == null ? null : Number(h.raw.capacity_mw),
        lon: h.lon,
        lat: h.lat,
      });
    } else {
      const num = (v: unknown) => (v == null ? undefined : Number(v));
      const str = (v: unknown) => (v == null ? undefined : String(v));
      onSelect({
        kind: "substation",
        name: String(h.raw.name || "Unnamed station"),
        voltage_kv: h.raw.voltage_kv == null ? null : Number(h.raw.voltage_kv),
        status: String(h.raw.status ?? "existing"),
        lon: h.lon,
        lat: h.lat,
        elecStatus: str(h.raw.elec_status),
        matchConfidence: str(h.raw.match_confidence),
        psseBus: num(h.raw.psse_bus),
        psseBusName: str(h.raw.psse_bus_name),
        psseKv: num(h.raw.psse_kv),
        transformerMva: num(h.raw.transformer_mva),
        transformerMvaInstalled: num(h.raw.transformer_mva_installed),
        genMw: num(h.raw.gen_mw),
        genMwInstalled: num(h.raw.gen_mw_installed),
        kvSource: str(h.raw.psse_kv_source),
        transformerSource: str(h.raw.transformer_mva_source),
        genSource: str(h.raw.gen_mw_source),
      });
    }
    setQuery("");
    setHits([]);
  }

  function runSearch(q: string) {
    setQuery(q);
    setActiveHit(0);
    const needle = q.trim().toLowerCase();
    if (needle.length < 2) {
      setHits([]);
      return;
    }
    const scored = searchIndexRef.current
      .map((h) => {
        // every spelling this feature answers to, including the corrected
        // one: the plant is "Terbela" in the data and "Tarbela" everywhere
        // else, and typing the real spelling has to find it
        const positions = searchTerms(h.name)
          .map((t) => t.indexOf(needle))
          .filter((i) => i !== -1);
        if (positions.length === 0) return null;
        // a match at the start beats one buried mid-word, and a power plant
        // beats a grid station of the same name (searching "Tarbela" means
        // the power station far more often than the substation next to it)
        const score = Math.min(...positions) + (h.kind === "plant" ? 0 : 0.5);
        return { h, score };
      })
      .filter((x): x is { h: SearchHit; score: number } => x !== null)
      .sort((a, b) => a.score - b.score || a.h.name.localeCompare(b.h.name))
      .slice(0, 8)
      .map((x) => x.h);
    setHits(scored);
  }

  function applyVisibility() {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const cur = layersRef.current;
    const dmg = damagePropRef.current;
    const set = (id: string, on: boolean) => {
      if (map.getLayer(id))
        map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    };
    set("mv-lines", !!cur.mv);
    set("plants-core", !!cur.plants);
    set("plants-glow", !!cur.plants);
    set("plants-pulse", !!cur.plants);
    // NTDC GIS primary layers
    set("ntdc-500", !!cur.ntdc500);
    set("ntdc-500-flow", !!cur.ntdc500);
    set("ntdc-220", !!cur.ntdc220);
    set("ntdc-220-flow", !!cur.ntdc220);
    set("ntdc-planned", !!cur.ntdcPlanned);
    set("corridor-ac", !!cur.corridor);
    set("corridor-hvdc", !!cur.corridor);
    set("corridor-n1-critical", !!cur.corridor);
    set("stations-l1", !!cur.stations);
    set("stations-l2", !!cur.stations);
    // the risk choropleth answers a different question with the same
    // canvas; both fills at once are unreadable, so provinces yield.
    // While a damage result is showing, the damage choropleth owns the
    // district canvas and the risk layer stands down too.
    // one district canvas: damage wins, then climate risk, then losses;
    // the province balance fill yields to all of them
    const lossesOn = !!cur.discolosses && !cur.climaterisk && !dmg;
    set("province-fill", !!cur.provinces && !cur.climaterisk && !lossesOn);
    set("province-outline", !!cur.provinces && !cur.climaterisk && !lossesOn);
    set("ntdc-subs", !!cur.subs);
    // a flood result turns the 2022 water on by itself; clearing the
    // result hands the layer back to the checkbox
    set("flood-2022-fill", !!cur.flood2022 || !!dmg?.flood);
    set("flood-2022-line", !!cur.flood2022 || !!dmg?.flood);
    set("district-risk-fill", !!cur.climaterisk && !dmg);
    set("district-risk-line", !!cur.climaterisk && !dmg);
    set("disco-loss-fill", lossesOn);
    set("disco-loss-line", lossesOn);
    set("district-damage-fill", !!dmg);
    set("district-damage-line", !!dmg);
    set("damage-subs", !!dmg?.flood);
    set("damage-stations", !!dmg?.flood);
    set("damage-plants-ring", !!dmg?.flood);
    set("damage-plants", !!dmg?.flood);
    set("ntdc-subs-ring", !!cur.subs);
    // invisible click/hover targets follow their visible layer exactly, so a
    // hidden dot is never clickable
    set("plants-hit", !!cur.plants);
    set("subs-hit", !!cur.subs);
    set("stations-hit-l1", !!cur.stations);
    set("stations-hit-l2", !!cur.stations);
    // OSM legacy layers
    set("line-500", !!cur.osmhv);
    set("line-220", !!cur.osmhv);
    set("line-132", !!cur["132"]);
    set("line-66", !!cur["66"]);
    set("line-unknown", !!cur.unknown);
  }

  /** Recolour the corridor layers from the latest stress numbers (live API
      result or static baseline). Gray = no data for that corridor. */
  function applyCorridorPaint() {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const cur = corridorsPropRef.current ?? [];
    corridorsRef.current = new Map(cur.map((c) => [c.corridor, c]));
    // Damage mode: headroom is not an achievement during a disaster, so
    // the green bucket reads neutral; amber and red keep their meaning.
    const damageOn = !!damagePropRef.current;
    const expr: any[] = ["match", ["get", "corridor"]];
    for (const c of cur) {
      const col = corridorColor(c.utilization);
      expr.push(c.corridor,
                damageOn && col === CORRIDOR_GREEN ? CORRIDOR_GRAY : col);
    }
    expr.push(CORRIDOR_GRAY);
    for (const id of ["corridor-ac", "corridor-hvdc"]) {
      if (map.getLayer(id)) {
        map.setPaintProperty(
          id,
          "line-color",
          cur.length ? (expr as any) : CORRIDOR_GRAY
        );
      }
    }
  }
  const corridorsDep = JSON.stringify(corridors ?? null);
  useEffect(() => {
    applyCorridorPaint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [corridorsDep]);

  /** Reshade provinces from the latest engine zone balances (live scenario
      result or static baseline) - same data path as the corridor layer. */
  function applyZonePaint() {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const cur = zonesPropRef.current ?? [];
    zonesRef.current = new Map(cur.map((z) => [z.zone, z]));
    if (!map.getLayer("province-fill")) return;
    // Damage mode: the supply-versus-demand shading (green included)
    // stands down; the red district choropleth carries the story.
    if (damagePropRef.current) {
      map.setPaintProperty("province-fill", "fill-color", "rgba(0,0,0,0)");
      return;
    }
    // When the demand heat field is on, the province fill steps back to a
    // neutral slate base so the red/green balance shading can't collide
    // with the heat ramp - the popup/inspector still carry the numbers.
    if (layersRef.current.demand) {
      // Muted but DIFFERENTIATED neutral tints per province, so the
      // country still reads as regions under the demand field.
      map.setPaintProperty("province-fill", "fill-color", [
        "match", ["get", "zone"],
        "Punjab", "rgba(148,140,126,0.16)",
        "Sindh", "rgba(122,134,150,0.16)",
        "KPK", "rgba(128,144,131,0.16)",
        "Balochistan", "rgba(151,137,116,0.14)",
        "AJK/GB", "rgba(137,130,149,0.14)",
        "rgba(128,128,128,0.10)",
      ] as any);
      return;
    }
    const expr: any[] = ["match", ["get", "zone"]];
    for (const z of cur) {
      expr.push(z.zone, zoneFill(z));
    }
    expr.push("rgba(0,0,0,0)");
    if (map.getLayer("province-fill")) {
      map.setPaintProperty(
        "province-fill",
        "fill-color",
        cur.length ? (expr as any) : "rgba(0,0,0,0)"
      );
    }
  }
  const zonesDep = JSON.stringify(zones ?? null);
  useEffect(() => {
    applyZonePaint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zonesDep]);

  /** Repaint the damage overlay: the red district choropleth plus, for a
      flood, the flooded stations and knocked-out plants. Re-runs the
      paints damage mode overrides, so leaving the mode (clearing the
      result) restores the normal map. */
  function applyDamagePaint() {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const dmg = damagePropRef.current;
    if (map.getLayer("district-damage-fill")) {
      const entries = Object.entries(dmg?.districtLossMw ?? {});
      if (dmg && entries.length > 0) {
        const fill: any[] = ["match", ["get", "adm2_name"]];
        const line: any[] = ["match", ["get", "adm2_name"]];
        for (const [name, mw] of entries) {
          const t = Math.min(1, mw / Math.max(1, dmg.maxLossMw));
          fill.push(name, `rgba(178,58,46,${(0.1 + 0.48 * t).toFixed(3)})`);
          line.push(name, 0.55);
        }
        fill.push("rgba(0,0,0,0)");
        line.push(0);
        map.setPaintProperty("district-damage-fill", "fill-color", fill as any);
        map.setPaintProperty("district-damage-line", "line-opacity", line as any);
      } else {
        map.setPaintProperty(
          "district-damage-fill", "fill-color", "rgba(0,0,0,0)");
        map.setPaintProperty("district-damage-line", "line-opacity", 0);
      }
    }
    if (map.getLayer("damage-subs"))
      map.setFilter("damage-subs",
        ["in", ["get", "name"], ["literal", dmg?.floodSubs ?? []]] as any);
    if (map.getLayer("damage-stations"))
      map.setFilter("damage-stations",
        ["in", ["get", "name"],
         ["literal", dmg?.floodDemandStations ?? []]] as any);
    const src = map.getSource("damage-plants-src") as
      maplibregl.GeoJSONSource | undefined;
    if (src) {
      src.setData({
        type: "FeatureCollection",
        features: (dmg?.outPlants ?? []).map((p) => ({
          type: "Feature",
          properties: {
            name: p.name ?? "Power plant",
            fuel: p.fuel,
            capacity_mw: p.capacity_mw,
            impact: p.impact,
          },
          geometry: { type: "Point", coordinates: [p.lon, p.lat] },
        })),
      } as any);
    }
  }
  const damageDep = JSON.stringify(damage ?? null);
  useEffect(() => {
    applyDamagePaint();
    applyZonePaint();
    applyCorridorPaint();
    applyVisibility();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [damageDep]);

  // init once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: STYLE,
      center: [69.3, 30.4],
      zoom: 4.4,
      minZoom: 3,
      maxZoom: 12,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    console.info("[wattlas map] created");
    map.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "top-right"
    );

    // Keep the canvas sized to its container. Critical when the map lives in a
    // grid/flex cell or a lazily-mounted component: the size often isn't settled
    // when MapLibre first measures it, leaving the canvas 0×0 (blank).
    const ro = new ResizeObserver(() => map.resize());
    if (containerRef.current) ro.observe(containerRef.current);

    map.on("error", (e) => {
      // tile/style errors are non-fatal but worth surfacing in the console
      console.error("[wattlas map]", (e as { error?: unknown }).error ?? e);
    });

    let raf = 0;
    // if the style never loads (e.g. no network), show a fallback
    const failTimer = setTimeout(() => {
      if (!loadedRef.current) setStatus("error");
    }, 10000);

    map.on("load", async () => {
      // basemap place labels stay in English at every zoom
      applyLabelLanguage(map);
      // debug/console handle; harmless in production
      (window as unknown as { __gridMap?: maplibregl.Map }).__gridMap = map;
      clearTimeout(failTimer);
      map.resize(); // guard against a 0-size container at init
      requestAnimationFrame(() => map.resize());
      setTimeout(() => map.resize(), 300);
      console.info("[wattlas map] style loaded");
      const [data, ntdcLines, ntdcSubs, corridorLines, provinces,
             demandStations, corridorN1, disputed] =
        await Promise.all([
          fetch("/data/grid.json").then((r) => r.json()),
          fetch("/data/ntdc_lines.geojson").then((r) => r.json()),
          fetch("/data/ntdc_substations.geojson").then((r) => r.json()),
          fetch("/data/corridor_lines.geojson").then((r) => r.json()),
          fetch("/data/provinces.geojson").then((r) => r.json()),
          fetch("/data/stations.geojson").then((r) => r.json()),
          fetch("/data/corridor_n1.json").then((r) => r.json())
            .catch(() => null),
          fetch("/data/kashmir_region.geojson").then((r) => r.json())
            .catch(() => null),
        ]);
      n1Ref.current = corridorN1;

      const plantsGeo: any = {
        type: "FeatureCollection",
        features: data.plants.map((p: any) => ({
          type: "Feature",
          properties: {
            name: p.name,
            fuel: p.fuel,
            capacity_mw: p.capacity_mw,
          },
          geometry: { type: "Point", coordinates: [p.lon, p.lat] },
        })),
      };
      map.addSource("plants", { type: "geojson", data: plantsGeo });

      /* Search index: plants and substations, the two named point datasets.
         Demand stations are deliberately out - 1,658 auto-generated station
         names would swamp a type-ahead that exists to find a specific plant. */
      searchIndexRef.current = [
        ...data.plants.map((p: any) => ({
          kind: "plant" as const,
          name: String(p.name ?? ""),
          sub: `${p.fuel}${p.capacity_mw ? ` · ${Number(p.capacity_mw).toLocaleString("en-PK")} MW` : ""}`,
          lon: p.lon,
          lat: p.lat,
          raw: p,
        })),
        ...(ntdcSubs.features ?? []).map((f: any) => ({
          kind: "substation" as const,
          name: String(f.properties?.name ?? ""),
          sub: f.properties?.voltage_kv ? `${f.properties.voltage_kv} kV` : "NTDC",
          lon: f.geometry.coordinates[0],
          lat: f.geometry.coordinates[1],
          raw: f.properties ?? {},
        })),
      ].filter((h) => h.name);
      map.addSource("lines", { type: "geojson", data: data.lines });
      map.addSource("ntdc-lines", { type: "geojson", data: ntdcLines });
      // 2022 flood extent (UNOSAT VIIRS composite), off by default.
      // Added before the point layers so water sits under every dot.
      try {
        const floodResp = await fetch("/data/flood_2022.geojson");
        if (floodResp.ok) {
          map.addSource("flood-2022", {
            type: "geojson",
            data: await floodResp.json(),
          });
          map.addLayer({
            id: "flood-2022-fill",
            type: "fill",
            source: "flood-2022",
            layout: { visibility: "none" },
            paint: { "fill-color": "#3E7FA8", "fill-opacity": 0.32 },
          });
          map.addLayer({
            id: "flood-2022-line",
            type: "line",
            source: "flood-2022",
            layout: { visibility: "none" },
            paint: { "line-color": "#3E7FA8", "line-opacity": 0.5,
                     "line-width": 0.6 },
          });
        }
      } catch {
        /* flood layer missing: the toggle simply shows nothing */
      }

      const riskDataRef = { current: null as Record<string, {
        flood_share: number; unserved_today_mw: number;
        added_worst_mw: number; rating: string }> | null };
      // "Losses and theft by DISCO": per-district hover lines, composed
      // from the published loss file - never hard-coded numbers.
      const lossHoverRef = { current: null as Record<string, string> | null };
      // district climate-risk choropleth (off by default). Colour by the
      // derived low/medium/high rating; hover card carries the three
      // components in plain words.
      try {
        const [riskResp, distResp, lossResp, ddResp] = await Promise.all([
          fetch("/data/district_climate_risk.json"),
          fetch("/data/pk_districts_simplified.geojson"),
          fetch("/data/disco_losses.json").catch(() => null),
          fetch("/data/district_demand.json").catch(() => null),
        ]);
        if (riskResp.ok && distResp.ok) {
          const risk = await riskResp.json();
          const dgj = await distResp.json();
          for (const f of dgj.features) {
            const r = risk.districts[f.properties.adm2_name];
            f.properties._risk = r ? r.rating : "low";
            f.properties._risk_index = r ? r.index : 0;
          }
          riskDataRef.current = risk.districts;
          map.addSource("district-risk", { type: "geojson", data: dgj });
          map.addLayer({
            id: "district-risk-fill",
            type: "fill",
            source: "district-risk",
            layout: { visibility: "none" },
            paint: {
              "fill-color": [
                "match", ["get", "_risk"],
                "high", "#B23A2E",
                "medium", "#C47E25",
                "#9AA3A8",
              ],
              "fill-opacity": [
                "match", ["get", "_risk"],
                "high", 0.42, "medium", 0.3, 0.1,
              ],
            },
          });
          map.addLayer({
            id: "district-risk-line",
            type: "line",
            source: "district-risk",
            layout: { visibility: "none" },
            paint: { "line-color": "#6B7280", "line-width": 0.4,
                     "line-opacity": 0.5 },
          });
          // Damage choropleth - same district polygons, painted per run
          // from the `damage` prop (MW lost, light-to-dark red). Hidden
          // until a damage result is showing.
          map.addLayer({
            id: "district-damage-fill",
            type: "fill",
            source: "district-risk",
            layout: { visibility: "none" },
            paint: { "fill-color": "rgba(0,0,0,0)" },
          });
          map.addLayer({
            id: "district-damage-line",
            type: "line",
            source: "district-risk",
            layout: { visibility: "none" },
            paint: { "line-color": "#B23A2E", "line-width": 0.5,
                     "line-opacity": 0 },
          });

          // ── Losses and theft by DISCO ────────────────────────────────
          // Each district wears its DISCO's excess T&D loss above the
          // NEPRA target, light to dark red (FY25, SIR 2025; estimated
          // proxy for theft and admin loss). Values and hover words come
          // from the published data file.
          if (lossResp?.ok && ddResp?.ok) {
            const lossJ = await lossResp.json();
            const ddJ = await ddResp.json();
            const byDisco: Record<string, any> = {};
            for (const d of lossJ.discos ?? []) byDisco[d.disco] = d;
            const name2disco: Record<string, string> = {};
            for (const d of Object.values(ddJ.districts ?? {}) as any[])
              if (d?.disco) name2disco[d.name] = d.disco;
            const fillExpr: any[] = ["match", ["get", "adm2_name"]];
            const hover: Record<string, string> = {};
            for (const f of dgj.features) {
              const name = f.properties.adm2_name as string;
              const disco = name2disco[name];
              const L = disco ? byDisco[disco] : null;
              if (!L) continue;
              const t = Math.min(1, Math.max(0, L.excess_pts) / 25);
              fillExpr.push(
                name,
                L.excess_pts > 0
                  ? `rgba(178,58,46,${(0.08 + 0.5 * t).toFixed(3)})`
                  : "rgba(120,120,120,0.06)"
              );
              const rs =
                L.impact_rs_bn != null && L.excess_pts > 0
                  ? ` That costs about Rs ${Math.round(L.impact_rs_bn)} billion a year.`
                  : "";
              const proxyNote = L.loss_basis?.startsWith("estimated")
                ? `No separate NEPRA figure for ${disco}; PESCO's level applies (estimated). `
                : "";
              const main =
                L.excess_pts > 0
                  ? `${disco} loses ${Math.round(L.actual_pct)}% of the power it buys, ` +
                    `${Math.round(L.excess_pts)} points above NEPRA's target.${rs}`
                  : `${disco} loses ${Math.round(L.actual_pct)}% of the power it buys, within NEPRA's target.`;
              hover[name] =
                `<strong>${disco}</strong> · ${name}<br/>` +
                `<span>${proxyNote}${main}</span><br/>` +
                `<span>With unpaid bills counted, ${Math.round(L.atc_pct)}% of its ` +
                `power is never paid for (AT&C, estimated).</span>`;
            }
            fillExpr.push("rgba(0,0,0,0)");
            lossHoverRef.current = hover;
            map.addLayer({
              id: "disco-loss-fill",
              type: "fill",
              source: "district-risk",
              layout: { visibility: "none" },
              paint: { "fill-color": fillExpr as any },
            });
            map.addLayer({
              id: "disco-loss-line",
              type: "line",
              source: "district-risk",
              layout: { visibility: "none" },
              paint: { "line-color": "#8A8275", "line-width": 0.4,
                       "line-opacity": 0.45 },
            });
          }
        }
      } catch {
        /* risk layer missing: the toggle shows nothing */
      }

      map.addSource("ntdc-subs", { type: "geojson", data: ntdcSubs });
      map.addSource("corridor-lines", { type: "geojson", data: corridorLines });
      map.addSource("provinces", { type: "geojson", data: provinces });

      // ── Province balance shading ──────────────────────────────────────
      // Added FIRST so every network layer draws above the fill. Colour is
      // driven per zone from the `zones` prop (engine delivered balances -
      // live API result or static baseline); alpha is baked into the fill
      // so the basemap stays readable. Boundaries: Natural Earth,
      // cartographic context only.
      map.addLayer({
        id: "province-fill",
        type: "fill",
        source: "provinces",
        paint: { "fill-color": "rgba(0,0,0,0)" },
      });
      map.addLayer({
        id: "province-outline",
        type: "line",
        source: "provinces",
        paint: {
          "line-color": "#8A8275",
          "line-opacity": 0.35,
          "line-width": 1,
        },
      });

      /* Ladakh. This map had no depiction of it, so the region took whatever the
         basemap tiles assert. Drawn here as part of the country, above the
         province fill and beneath every network layer, carrying no data at all.
         Everything west of it - Azad Kashmir, Gilgit-Baltistan, the Valley,
         Jammu - is already in provinces.geojson and keeps its own colour.
         See disputed-layer.ts. */
      addDisputedDepiction(map, disputed, {
        fillColor: "#D8D5CE",
        fillOpacity: 0.55,
      });

      // OSM-derived lines (legacy / secondary - drawn beneath the NTDC layers)
      for (const d of LINE_DEFS) {
        map.addLayer({
          id: d.id,
          type: "line",
          source: "lines",
          filter: ["==", ["get", "voltage"], d.voltage] as any,
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": d.color,
            "line-opacity": 0.82,
            "line-width": lineWidth(d.width),
          },
        });
      }

      // NTDC GIS - PRIMARY transmission layers (real geolocated routes).
      // Existing network, solid, by voltage tier:
      map.addLayer({
        id: "ntdc-220",
        type: "line",
        source: "ntdc-lines",
        filter: ["all",
          ["==", ["get", "status"], "existing"],
          ["==", ["get", "voltage_kv"], 220]] as any,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": NTDC_220,
          "line-opacity": 0.9,
          "line-width": lineWidth(1.5),
        },
      });
      map.addLayer({
        id: "ntdc-500",
        type: "line",
        source: "ntdc-lines",
        filter: ["all",
          ["==", ["get", "status"], "existing"],
          ["==", ["get", "voltage_kv"], 500]] as any,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": NTDC_500,
          "line-opacity": 0.9,
          "line-width": lineWidth(2.2),
        },
      });
      // Ongoing + future projects (incl. 765 kV) - dashed, colour by voltage
      map.addLayer({
        id: "ntdc-planned",
        type: "line",
        source: "ntdc-lines",
        filter: ["!=", ["get", "status"], "existing"] as any,
        layout: { "line-cap": "butt", "line-join": "round" },
        paint: {
          "line-color": NTDC_VOLT_COLOR,
          "line-opacity": 0.65,
          "line-width": lineWidth(1.2),
          "line-dasharray": [2.2, 1.8],
        },
      });

      // luminous "current" running along the NTDC 500 kV backbone - the dash
      // is marched along the line in the animation loop to read as energy flow.
      map.addLayer({
        id: "ntdc-500-flow",
        type: "line",
        source: "ntdc-lines",
        filter: ["all",
          ["==", ["get", "status"], "existing"],
          ["==", ["get", "voltage_kv"], 500]] as any,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": FLOW_COLOR,
          "line-opacity": 0.9,
          "line-width": lineWidth(1.1),
          "line-dasharray": [0, 4, 3],
        },
      });

      // a second, dimmer current on the 220 kV tier (the secondary backbone),
      // marched at a different pace so the two don't pulse in lockstep.
      map.addLayer({
        id: "ntdc-220-flow",
        type: "line",
        source: "ntdc-lines",
        filter: ["all",
          ["==", ["get", "status"], "existing"],
          ["==", ["get", "voltage_kv"], 220]] as any,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": FLOW_COLOR_220,
          "line-opacity": 0.6,
          "line-width": lineWidth(0.65),
          "line-dasharray": [0, 4, 3],
        },
      });

      // ── Corridor stress overlay ───────────────────────────────────────
      // Inter-provincial cut-set member routes, coloured by utilisation =
      // required transfer (zonal balance model) / rated capacity (PSS/E).
      // Zonal estimate, NOT power-flow-solved line flows - the caption in
      // the console carries the full label. Colour is driven per corridor
      // from the `corridors` prop (live API result or static baseline).
      // Red halo under corridors whose N-1 loss strands demand (zonal
      // energy-balance adequacy - not stability/power flow). Drawn below
      // the utilisation colouring so the base styling stays unchanged.
      const criticalIds = corridorN1
        ? Object.entries(corridorN1.corridors ?? {})
            .filter(([, c]: any) => c.classification === "critical")
            .map(([id]) => id)
        : [];
      map.addLayer({
        id: "corridor-n1-critical",
        type: "line",
        source: "corridor-lines",
        filter: ["in", ["get", "corridor"],
                 ["literal", criticalIds]] as any,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#B23A2E",
          "line-opacity": 0.35,
          "line-width": lineWidth(8),
          "line-blur": 3,
        },
      });
      map.addLayer({
        id: "corridor-ac",
        type: "line",
        source: "corridor-lines",
        filter: ["==", ["get", "kind"], "ac"] as any,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": CORRIDOR_GRAY,
          "line-opacity": 0.92,
          "line-width": lineWidth(3.4),
        },
      });
      map.addLayer({
        id: "corridor-hvdc",
        type: "line",
        source: "corridor-lines",
        filter: ["==", ["get", "kind"], "hvdc"] as any,
        layout: { "line-cap": "butt", "line-join": "round" },
        paint: {
          "line-color": CORRIDOR_GRAY,
          "line-opacity": 0.92,
          "line-width": lineWidth(2.6),
          "line-dasharray": [1.6, 1.2],
        },
      });

      const corridorPopup = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        maxWidth: "290px",
        className: "corridor-popup",
      });
      const corridorHtml = (props: Record<string, unknown>) => {
        const c = corridorsRef.current.get(String(props.corridor));
        const head = `<strong>${String(props.corridor)
          .replace("<->", " ↔ ")}</strong><br/>${String(props.kmz_name ?? "")}`;
        if (!c) return `${head}<br/><em>no stress data loaded</em>`;
        const pct = (c.utilization * 100).toFixed(1);
        const unit = c.kind === "hvdc" ? "MW" : "MVA";
        return (
          `${head}<br/>` +
          `required ${Math.round(c.required_mw).toLocaleString("en-PK")} MW / ` +
          `capacity ${Math.round(c.capacity).toLocaleString("en-PK")} ${unit}` +
          `<br/><strong>${pct}% utilised</strong>`
        );
      };
      for (const id of ["corridor-ac", "corridor-hvdc"]) {
        map.on("mousemove", id, (e) => {
          const f = e.features?.[0];
          if (!f) return;
          corridorPopup
            .setLngLat(e.lngLat)
            .setHTML(corridorHtml(f.properties as Record<string, unknown>))
            .addTo(map);
        });
        map.on("mouseleave", id, () => corridorPopup.remove());
        map.on("click", id, (e) => {
          const f = e.features?.[0];
          if (!f) return;
          const props = f.properties as Record<string, unknown>;
          const c = corridorsRef.current.get(String(props.corridor));
          const n1 = n1Ref.current?.corridors?.[String(props.corridor)];
          onSelect({
            kind: "corridor",
            corridor: String(props.corridor),
            lineName: String(props.kmz_name ?? ""),
            hvdc: props.kind === "hvdc",
            requiredMw: c?.required_mw,
            capacityMva: c?.capacity,
            utilization: c?.utilization,
            geometrySource: String(props.geometry_source ?? ""),
            n1Status: n1?.classification,
            n1BaseFlowMw: n1?.base_flow_mw,
            n1StrandedTotalMw: n1?.additional_unserved_total_mw,
            n1StrandedByZone: n1?.additional_unserved_by_zone_mw,
          });
        });
      }

      // ── Demand stations (MTLF spatial layer) ──────────────────────────
      // 1,658 grid stations with demand: sized by peak MW, steel blue with
      // a white stroke so they read as load points - smaller and cooler
      // than plants, lighter than the NTDC substations. Zoom-gated: only
      // the largest carry national zoom; the long tail reveals on zoom-in.
      map.addSource("demand-stations", {
        type: "geojson",
        data: demandStations,
      });
      // 1,334 stations >=10 MW render from national zoom as MW-scaled
      // dots (small ones stay small rather than hidden) so the grid's
      // density is visible; the <10 MW tail reveals from z6.5.
      const stationPaint: any = {
        "circle-color": "#4A7AA5",
        "circle-opacity": 0.78,
        "circle-stroke-color": "#FFFFFF",
        "circle-stroke-width": 0.6,
        "circle-radius": [
          "interpolate", ["linear"], ["zoom"],
          4.4, ["interpolate", ["linear"], ["get", "mw"],
                5, 1.7, 20, 2.3, 60, 3.1, 120, 4.2, 250, 5.4],
          8, ["interpolate", ["linear"], ["get", "mw"],
              5, 3, 20, 4.2, 60, 5.6, 120, 7.2, 250, 8.8],
        ],
      };
      map.addLayer({
        id: "stations-l1", type: "circle", source: "demand-stations",
        filter: [">=", ["get", "mw"], 10] as any,
        paint: stationPaint,
      });
      map.addLayer({
        id: "stations-l2", type: "circle", source: "demand-stations",
        minzoom: 6.5,
        filter: ["<", ["get", "mw"], 10] as any,
        paint: stationPaint,
      });
      // Hover for stations (and plants, and substations) is handled by the
      // single point handler further down, so that overlapping dots resolve
      // to the nearest one rather than to whichever layer fires last.

      // NTDC grid stations - named, clickable. Diamond-feel: dark core with a
      // white ring so they read as infrastructure, distinct from plant dots.
      map.addLayer({
        id: "ntdc-subs-ring",
        type: "circle",
        source: "ntdc-subs",
        paint: {
          "circle-color": "#FFFFFF",
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 3.2, 8, 6.5] as any,
          "circle-opacity": 0.9,
        },
      });
      map.addLayer({
        id: "ntdc-subs",
        type: "circle",
        source: "ntdc-subs",
        paint: {
          "circle-color": SUB_COLOR,
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 2, 8, 4.5] as any,
          "circle-stroke-color": NTDC_VOLT_COLOR,
          "circle-stroke-width": 1.4,
          "circle-opacity": ["match", ["get", "status"], "existing", 0.95, 0.55] as any,
        },
      });

      // glowing halo + solid core for plants
      map.addLayer({
        id: "plants-glow",
        type: "circle",
        source: "plants",
        paint: {
          "circle-color": FUEL_COLOR,
          "circle-radius": GLOW_RADIUS,
          "circle-blur": 1,
          "circle-opacity": 0.22,
        },
      });
      // expanding "ping" ring - radius grows and fades out on a loop (animation
      // loop drives it). Transparent fill, coloured stroke = a clean ripple.
      map.addLayer({
        id: "plants-pulse",
        type: "circle",
        source: "plants",
        paint: {
          "circle-color": "rgba(0,0,0,0)",
          "circle-radius": CORE_RADIUS,
          "circle-stroke-color": FUEL_COLOR,
          "circle-stroke-width": 1.4,
          "circle-stroke-opacity": 0,
          "circle-opacity": 0,
        },
      });
      map.addLayer({
        id: "plants-core",
        type: "circle",
        source: "plants",
        paint: {
          "circle-color": FUEL_COLOR,
          "circle-radius": CORE_RADIUS,
          "circle-stroke-color": "#FFFFFF",
          "circle-stroke-width": 0.9,
          "circle-stroke-opacity": 0.85,
          "circle-opacity": 0.78,
        },
      });

      // ── Flood damage markers ──────────────────────────────────────────
      // Red overlays for a flood result: the flooded grid stations (NTDC
      // subs + demand stations, filtered by name) and the plants the water
      // takes out (own source, filled from the scenario response). Hidden
      // until a flood result is showing; drawn above the normal dots so
      // red reads as the state of that asset.
      map.addLayer({
        id: "damage-stations",
        type: "circle",
        source: "demand-stations",
        layout: { visibility: "none" },
        filter: ["in", ["get", "name"], ["literal", []]] as any,
        paint: {
          "circle-color": "#B23A2E",
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 3, 8, 6.5] as any,
          "circle-stroke-color": "#FFFFFF",
          "circle-stroke-width": 1,
          "circle-opacity": 0.95,
        },
      });
      map.addLayer({
        id: "damage-subs",
        type: "circle",
        source: "ntdc-subs",
        layout: { visibility: "none" },
        filter: ["in", ["get", "name"], ["literal", []]] as any,
        paint: {
          "circle-color": "#B23A2E",
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 4, 8, 8] as any,
          "circle-stroke-color": "#FFFFFF",
          "circle-stroke-width": 1.2,
          "circle-opacity": 0.95,
        },
      });
      map.addSource("damage-plants-src", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "damage-plants-ring",
        type: "circle",
        source: "damage-plants-src",
        layout: { visibility: "none" },
        paint: {
          "circle-color": "#B23A2E",
          "circle-radius": ["interpolate", ["linear"],
            ["coalesce", ["get", "capacity_mw"], 0],
            0, 6, 100, 9, 500, 12, 1500, 15, 3500, 17] as any,
          "circle-blur": 0.8,
          "circle-opacity": ["match", ["get", "impact"],
            "offline", 0.45, 0.28] as any,
        },
      });
      map.addLayer({
        id: "damage-plants",
        type: "circle",
        source: "damage-plants-src",
        layout: { visibility: "none" },
        paint: {
          "circle-color": "#B23A2E",
          "circle-radius": ["interpolate", ["linear"],
            ["coalesce", ["get", "capacity_mw"], 0],
            0, 2.5, 100, 4, 500, 6, 1500, 7.5, 3500, 8.5] as any,
          "circle-stroke-color": "#FFFFFF",
          "circle-stroke-width": 1,
          "circle-opacity": ["match", ["get", "impact"],
            "offline", 0.95, 0.6] as any,
        },
      });

      /* ── Invisible hit targets ───────────────────────────────────────────
         The visible dots run 2-9 px, which asks for pixel-perfect aim and only
         really works zoomed in. These transparent circles carry the pointer
         events instead: one HIT_RADIUS-px target per feature at every zoom. A
         fully transparent layer is still returned by queryRenderedFeatures, so
         nothing is drawn and everything is clickable. They mirror each visible
         layer's filter and minzoom so a dot that is not on the map cannot be
         hit, and they are toggled by the same checkbox (see applyVisibility).
         Overlap is settled by distance in pickPoint(), not by paint order. */
      // the risk choropleth was added before the province layers, so it
      // rendered beneath them; lift it to sit above the province fill but
      // below the grid lines and every point layer
      if (map.getLayer("district-risk-fill")) {
        const above = ["ntdc-500", "stations-l1", "plants-glow"]
          .find((l) => !!map.getLayer(l));
        map.moveLayer("district-risk-fill", above);
        map.moveLayer("district-risk-line", above);
        map.moveLayer("district-damage-fill", above);
        map.moveLayer("district-damage-line", above);
        if (map.getLayer("disco-loss-fill")) {
          map.moveLayer("disco-loss-fill", above);
          map.moveLayer("disco-loss-line", above);
        }
      }

      const riskPopup = new maplibregl.Popup({
        closeButton: false, closeOnClick: false, offset: 8,
        className: "grid-popup",
      });
      map.on("mousemove", "district-risk-fill", (e) => {
        // yield to ANY hovered point, stations included - their card and
        // this one must never stack
        if (pickPoint(e.point) !== null) { riskPopup.remove(); return; }
        const f = e.features?.[0];
        const name = f?.properties?.adm2_name as string | undefined;
        const r = name ? riskDataRef.current?.[name] : undefined;
        if (!name || !r) return;
        provincePopup.remove();
        const short = r.unserved_today_mw >= 1
          ? `Already short at the 11pm peak (${Math.round(r.unserved_today_mw)} MW).`
          : "Not short at today's 11pm peak.";
        const adds = r.added_worst_mw >= 1
          ? ` A worst-case year adds ${Math.round(r.added_worst_mw).toLocaleString("en-PK")} MW without power.`
          : " A worst-case year adds little here.";
        const fl = r.flood_share >= 0.005
          ? ` ${Math.round(r.flood_share * 100)}% of the district was under water in 2022.`
          : "";
        riskPopup
          .setLngLat(e.lngLat)
          .setHTML(
            `<strong>${name}</strong>: ${r.rating} risk<br/>` +
            `<span>${short}${adds}${fl}</span>`
          )
          .addTo(map);
      });
      map.on("mouseleave", "district-risk-fill", () => riskPopup.remove());

      // Damage choropleth hover: the district's MW lost in the shown run.
      map.on("mousemove", "district-damage-fill", (e) => {
        if (pickPoint(e.point) !== null) { riskPopup.remove(); return; }
        const f = e.features?.[0];
        const name = f?.properties?.adm2_name as string | undefined;
        const mw = name
          ? damagePropRef.current?.districtLossMw?.[name]
          : undefined;
        if (!name || !mw || mw < 0.5) { riskPopup.remove(); return; }
        provincePopup.remove();
        riskPopup
          .setLngLat(e.lngLat)
          .setHTML(
            `<strong>${name}</strong>: ${Math.round(mw).toLocaleString("en-PK")} MW without power` +
            `<br/><span>Derived allocation for this run.</span>`
          )
          .addTo(map);
      });
      map.on("mouseleave", "district-damage-fill", () => riskPopup.remove());

      // Losses-and-theft hover: the DISCO's line, from the data file.
      map.on("mousemove", "disco-loss-fill", (e) => {
        if (pickPoint(e.point) !== null) { riskPopup.remove(); return; }
        const name = e.features?.[0]?.properties?.adm2_name as
          string | undefined;
        const html = name ? lossHoverRef.current?.[name] : undefined;
        if (!html) { riskPopup.remove(); return; }
        provincePopup.remove();
        riskPopup.setLngLat(e.lngLat).setHTML(html).addTo(map);
      });
      map.on("mouseleave", "disco-loss-fill", () => riskPopup.remove());

      const HIT_RADIUS = 20;
      const hitPaint: any = {
        "circle-radius": HIT_RADIUS,
        "circle-color": "#000000",
        "circle-opacity": 0,
      };
      map.addLayer({ id: "plants-hit", type: "circle", source: "plants", paint: hitPaint });
      map.addLayer({ id: "subs-hit", type: "circle", source: "ntdc-subs", paint: hitPaint });
      map.addLayer({
        id: "stations-hit-l1", type: "circle", source: "demand-stations",
        filter: [">=", ["get", "mw"], 10] as any, paint: hitPaint,
      });
      map.addLayer({
        id: "stations-hit-l2", type: "circle", source: "demand-stations",
        minzoom: 6.5, filter: ["<", ["get", "mw"], 10] as any, paint: hitPaint,
      });

      /** Layer id → what kind of thing it carries. */
      const HIT_KIND: Record<string, "plant" | "substation" | "station"> = {
        "plants-hit": "plant",
        "subs-hit": "substation",
        "stations-hit-l1": "station",
        "stations-hit-l2": "station",
      };

      /**
       * The point feature nearest the cursor, within HIT_RADIUS.
       *
       * Queried over a box rather than a pixel, then ranked by true distance
       * to the click: at national zoom a dozen dots sit inside the box and the
       * one the user aimed at is the closest one, not the one drawn last.
       */
      // Layers that lead somewhere when clicked. Demand stations do not:
      // everything the MTLF layer holds for them is already in the hover
      // card, so they answer hover only and never intercept a click.
      const CLICKABLE_HIT = ["plants-hit", "subs-hit"];

      function pickPoint(
        pt: { x: number; y: number },
        opts: { clickableOnly?: boolean } = {},
      ) {
        const pool = opts.clickableOnly ? CLICKABLE_HIT : Object.keys(HIT_KIND);
        const ids = pool.filter((l) => !!map.getLayer(l));
        if (!ids.length) return null;
        const box: [maplibregl.PointLike, maplibregl.PointLike] = [
          [pt.x - HIT_RADIUS, pt.y - HIT_RADIUS],
          [pt.x + HIT_RADIUS, pt.y + HIT_RADIUS],
        ];
        const feats = map.queryRenderedFeatures(box, { layers: ids });
        let best: maplibregl.MapGeoJSONFeature | null = null;
        let bestD = Infinity;
        for (const f of feats) {
          const c = (f.geometry as any)?.coordinates as [number, number];
          if (!c) continue;
          const p = map.project(c);
          const d = (p.x - pt.x) ** 2 + (p.y - pt.y) ** 2;
          // ties (stacked coincident dots) fall to the first, which is stable
          if (d < bestD) {
            bestD = d;
            best = f;
          }
        }
        if (!best || bestD > HIT_RADIUS ** 2) return null;
        return { feature: best, kind: HIT_KIND[best.layer.id] };
      }

      // Province hover/click - engine numbers with source labels. Suppressed
      // when the cursor is over a more specific interactive layer above: the
      // point hit targets included, so a dot always wins over the fill under it.
      const OVERLAYS = [
        "corridor-ac", "corridor-hvdc",
        "ntdc-500", "ntdc-220", "ntdc-planned",
      ];
      const overlayAt = (pt: maplibregl.PointLike) =>
        map.queryRenderedFeatures(pt, {
          layers: OVERLAYS.filter((l) => !!map.getLayer(l)),
        }).length > 0;
      // Only a point that actually opens something outranks a line or the
      // province fill; a demand station near the cursor must not make the
      // 500 kV line under it unclickable.
      const pointAt = (pt: { x: number; y: number }) =>
        pickPoint(pt, { clickableOnly: true }) !== null;

      const provincePopup = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        maxWidth: "300px",
        className: "corridor-popup",
      });
      map.on("mousemove", "province-fill", (e) => {
        const riskOn =
          map.getLayer("district-risk-fill") &&
          map.getLayoutProperty("district-risk-fill", "visibility") === "visible";
        if (riskOn || damagePropRef.current) {
          provincePopup.remove();
          return;
        }
        if (overlayAt(e.point) || pointAt(e.point)) {
          provincePopup.remove();
          return;
        }
        const f = e.features?.[0];
        if (!f) return;
        const z = zonesRef.current.get(String((f.properties as any).zone));
        if (!z) {
          provincePopup.remove();
          return;
        }
        // hover = glance only; the full breakdown + source caveats live in
        // the click inspector panel
        const d = Math.round(z.delivered_balance_mw);
        provincePopup
          .setLngLat(e.lngLat)
          .setHTML(
            `<strong>${z.zone}</strong> · ` +
            `${d >= 0 ? "+" : "−"}${Math.abs(d).toLocaleString("en-PK")} MW` +
            `${d < -1 ? " deficit" : ""} <em>· click for detail</em>`
          )
          .addTo(map);
      });
      map.on("mouseleave", "province-fill", () => provincePopup.remove());
      map.on("click", "province-fill", (e) => {
        if (overlayAt(e.point) || pointAt(e.point)) return;
        const f = e.features?.[0];
        if (!f) return;
        const z = zonesRef.current.get(String((f.properties as any).zone));
        onSelect({
          kind: "province",
          zone: String((f.properties as any).zone),
          availMw: z?.avail_mw,
          demandMw: z?.demand_mw,
          balanceMw: z?.balance_mw,
          transferMw: z?.transfer_mw,
          deliveredMw: z?.delivered_balance_mw,
        });
      });

      loadedRef.current = true;
      applyDamagePaint();
      applyVisibility();
      applyCorridorPaint();
      applyZonePaint();
      setStatus("ready");

      // interactions
      /* One handler for every point layer. Picking the nearest feature inside
         a 20 px box - rather than letting each layer answer for itself - is
         what makes overlapping dots at national zoom select the one actually
         aimed at, and it keeps plants, substations and demand stations in a
         single precedence order instead of racing each other. */
      const pointPopup = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        maxWidth: "280px",
        className: "corridor-popup point-popup",
      });

      /** Popup markup for a hovered point, in the reader's language. */
      function pointHTML(kind: string, props: any): string {
        const nameHTML = `<strong>${featureName(props.name) || "Unnamed"}</strong>`;
        if (kind === "plant") {
          const cap =
            props.capacity_mw == null
              ? "capacity not recorded"
              : `${Number(props.capacity_mw).toLocaleString("en-PK")} MW`;
          return `${nameHTML}<br/>${String(props.fuel ?? "")} · ${cap}` +
            `<br/><em>click for detail</em>`;
        }
        if (kind === "substation") {
          return nameHTML +
            (props.voltage_kv ? ` · ${props.voltage_kv} kV` : "") +
            (props.status && props.status !== "existing"
              ? `<br/>${props.status}`
              : "") +
            `<br/><em>click for detail</em>`;
        }
        const modelled = props.method !== "mtlf_measured";
        return nameHTML +
          (props.kv ? ` · ${props.kv} kV` : "") +
          `<br/>${props.disco} · ${Number(props.mw).toLocaleString("en-PK")} MW peak` +
          (modelled ? " <em>(modelled)</em>" : "") +
          (props.coord_tier !== "kmz_measured"
            ? "<br/><em>approximate location</em>"
            : "");
      }

      map.on("mousemove", (e) => {
        const p = pickPoint(e.point);
        if (!p) {
          pointPopup.remove();
          return;
        }
        // A point under the cursor always wins the tooltip: the province fill
        // handler stands down (pointAt), and only one popup is ever open, so
        // nothing can cover anything else.
        provincePopup.remove();
        map.getCanvas().style.cursor = "pointer";
        pointPopup
          .setLngLat(e.lngLat)
          .setHTML(pointHTML(p.kind, p.feature.properties as any))
          .addTo(map);
      });
      map.on("mouseout", () => pointPopup.remove());

      map.on("click", (e) => {
        const p = pickPoint(e.point, { clickableOnly: true });
        if (!p) return;
        const f = p.feature;
        const coords = (f.geometry as any).coordinates as [number, number];
        const props = f.properties as Record<string, unknown>;
        const num = (v: unknown) => (v == null ? undefined : Number(v));
        const str = (v: unknown) => (v == null ? undefined : String(v));
        if (p.kind === "plant") {
          onSelect({
            kind: "plant",
            name: String(props.name),
            fuel: String(props.fuel),
            capacity_mw:
              props.capacity_mw == null ? null : Number(props.capacity_mw),
            lon: coords[0],
            lat: coords[1],
          });
        } else if (p.kind === "substation") {
          onSelect({
            kind: "substation",
            name: String(props.name || "Unnamed station"),
            voltage_kv:
              props.voltage_kv == null ? null : Number(props.voltage_kv),
            status: String(props.status ?? "existing"),
            lon: coords[0],
            lat: coords[1],
            elecStatus: str(props.elec_status),
            matchConfidence: str(props.match_confidence),
            psseBus: num(props.psse_bus),
            psseBusName: str(props.psse_bus_name),
            psseKv: num(props.psse_kv),
            transformerMva: num(props.transformer_mva),
            transformerMvaInstalled: num(props.transformer_mva_installed),
            genMw: num(props.gen_mw),
            genMwInstalled: num(props.gen_mw_installed),
            kvSource: str(props.psse_kv_source),
            transformerSource: str(props.transformer_mva_source),
            genSource: str(props.gen_mw_source),
          });
        }
      });

      const ntdcLineIds = ["ntdc-500", "ntdc-220", "ntdc-planned"];
      for (const id of ntdcLineIds) {
        map.on("click", id, (e) => {
          if (pointAt(e.point)) return;
          const f = e.features?.[0];
          if (!f) return;
          const props = f.properties as Record<string, unknown>;
          const num = (v: unknown) => (v == null ? undefined : Number(v));
          const str = (v: unknown) => (v == null ? undefined : String(v));
          onSelect({
            kind: "line",
            voltage: props.voltage_kv ? `${props.voltage_kv} kV` : "unknown",
            name: props.name ? String(props.name) : undefined,
            status: props.status ? String(props.status) : undefined,
            source: NTDC_SOURCE_LABEL,
            elecStatus: str(props.elec_status),
            fromName: str(props.psse_from_name),
            toName: str(props.psse_to_name),
            circuits: num(props.n_circuits),
            circuitsInService: num(props.circuits_in_service),
            ratePerCkt: str(props.rate1_mva_per_ckt),
            rateTotalMva: num(props.rate_mva_total_in_service),
            rateSource: str(props.rate_source),
            matchNote: str(props.match_note),
          });
        });
      }

      const lineIds = LINE_DEFS.map((d) => d.id);
      for (const id of [...lineIds, ...ntdcLineIds, "ntdc-subs", "plants-core"]) {
        map.on("mouseenter", id, () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", id, () => {
          map.getCanvas().style.cursor = "";
        });
      }
      for (const id of lineIds) {
        map.on("click", id, (e) => {
          if (pointAt(e.point)) return;
          const f = e.features?.[0];
          if (!f) return;
          onSelect({
            kind: "line",
            voltage: String((f.properties as Record<string, unknown>).voltage),
            source: "OSM 2026",
          });
        });
      }

      // Keep the network "alive": plants breathe + ping, the backbone flows.
      // All disabled for users who prefer reduced motion.
      const reduce = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;
      if (!reduce) {
        // dash patterns stepped through to march the current along the backbone
        const DASH_SEQ: number[][] = [
          [0, 4, 3], [0.5, 4, 2.5], [1, 4, 2], [1.5, 4, 1.5],
          [2, 4, 1], [2.5, 4, 0.5], [3, 4, 0],
          [0, 0.5, 3, 3.5], [0, 1, 3, 3], [0, 1.5, 3, 2.5],
          [0, 2, 3, 2], [0, 2.5, 3, 1.5], [0, 3, 3, 1], [0, 3.5, 3, 0.5],
        ];
        const start = performance.now();
        let dashStep = -1;
        let dashStep220 = -1;

        const animate = (now: number) => {
          const t = (now - start) / 1000;
          const breath = 0.5 + 0.5 * Math.sin(t * 1.6); // 0..1

          // halo breathes in opacity + size - the "alive" pulse
          if (map.getLayer("plants-glow")) {
            map.setPaintProperty("plants-glow", "circle-opacity", 0.26 + 0.22 * breath);
            map.setPaintProperty("plants-glow", "circle-radius", ["*", GLOW_RADIUS, 0.92 + 0.16 * breath] as any);
          }

          // expanding ring radiates out from each node and fades (~3s loop)
          const p = (t % 3) / 3; // 0..1
          if (map.getLayer("plants-pulse")) {
            map.setPaintProperty("plants-pulse", "circle-radius", ["*", CORE_RADIUS, 1 + 1.9 * p] as any);
            map.setPaintProperty("plants-pulse", "circle-stroke-opacity", 0.5 * Math.pow(1 - p, 1.5));
          }

          // march the dash along the NTDC 500 kV backbone → current flowing
          const step = Math.floor(now / 55) % DASH_SEQ.length;
          if (step !== dashStep && map.getLayer("ntdc-500-flow")) {
            map.setPaintProperty("ntdc-500-flow", "line-dasharray", DASH_SEQ[step]);
            dashStep = step;
          }
          // 220 kV current - slower march so it reads as a distinct artery
          const step220 = Math.floor(now / 85) % DASH_SEQ.length;
          if (step220 !== dashStep220 && map.getLayer("ntdc-220-flow")) {
            map.setPaintProperty("ntdc-220-flow", "line-dasharray", DASH_SEQ[step220]);
            dashStep220 = step220;
          }

          // the dense 132/66 kV networks just shimmer in opacity - a gentle
          // sign of life, no marching dashes (which would crowd the map).
          if (map.getLayer("line-132")) {
            map.setPaintProperty("line-132", "line-opacity", 0.7 + 0.14 * (0.5 + 0.5 * Math.sin(t * 1.05)));
          }
          if (map.getLayer("line-66")) {
            map.setPaintProperty("line-66", "line-opacity", 0.7 + 0.14 * (0.5 + 0.5 * Math.sin(t * 1.4 + 2)));
          }

          raf = requestAnimationFrame(animate);
        };
        raf = requestAnimationFrame(animate);
      }
    });

    return () => {
      clearTimeout(failTimer);
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      loadedRef.current = false;
    };
  }, [onSelect]);

  // react to layer toggles; lazy-load MV GeoJSON on first enable
  useEffect(() => {
    const map = mapRef.current;
    if (
      layers.mv &&
      map &&
      loadedRef.current &&
      !mvLoadedRef.current &&
      !mvLoadingRef.current
    ) {
      mvLoadingRef.current = true;
      fetch("/data/mv.geojson")
        .then((r) => r.json())
        .then((data) => {
          if (mapRef.current !== map) return; // map was replaced
          map.addSource("mv-lines-src", { type: "geojson", data });
          map.addLayer(
            {
              id: "mv-lines",
              type: "line",
              source: "mv-lines-src",
              layout: { "line-cap": "butt", "line-join": "bevel" },
              paint: {
                "line-color": "#A082D2",
                "line-opacity": 0.28,
                "line-width": 0.45,
              },
            },
            "line-unknown" // insert beneath all HV layers
          );
          mvLoadedRef.current = true;
          mvLoadingRef.current = false;
          applyVisibility();
        })
        .catch(() => {
          mvLoadingRef.current = false;
        });
    }
    applyVisibility();
  }, [layers]);

  return (
    <>
      <div
        ref={containerRef}
        // Inline styles so MapLibre's own `.maplibregl-map { position: relative }`
        // can't override them and collapse the container to 0 height.
        style={{ position: "absolute", inset: 0 }}
        role="application"
        aria-label="Interactive map of Pakistan's electricity grid"
      />
      {/* Find a plant or station by name. Sits where the decorative coordinate
          readout used to: the corner is worth more as a way in than as scenery. */}
      {status === "ready" && (
        <div className="absolute left-3 top-3 z-[11] w-[210px] sm:w-[240px]">
          <div className="flex items-center gap-1.5 rounded-md border border-line bg-panel/95 px-2 py-1.5 backdrop-blur-sm">
            <Search className="h-3.5 w-3.5 shrink-0 text-muted" />
            <input
              value={query}
              onChange={(e) => runSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown")
                  setActiveHit((i) => Math.min(i + 1, hits.length - 1));
                else if (e.key === "ArrowUp")
                  setActiveHit((i) => Math.max(i - 1, 0));
                else if (e.key === "Enter" && hits[activeHit])
                  gotoHit(hits[activeHit]);
                else if (e.key === "Escape") {
                  setQuery("");
                  setHits([]);
                }
              }}
              placeholder="Find a power plant"
              aria-label="Find a power plant or substation"
              className="w-full bg-transparent text-[12px] text-fg outline-none placeholder:text-faint"
            />
            {query && (
              <button
                onClick={() => {
                  setQuery("");
                  setHits([]);
                }}
                aria-label="Clear search"
                className="rounded p-0.5 text-muted hover:text-fg"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          {hits.length > 0 && (
            <ul
              aria-label="Search results"
              className="mt-1 max-h-[220px] overflow-y-auto rounded-md border border-line bg-panel/95 py-1 backdrop-blur-sm"
            >
              {hits.map((h, i) => (
                <li key={`${h.kind}-${h.name}-${h.lon}`}>
                  <button
                    onClick={() => gotoHit(h)}
                    onMouseEnter={() => setActiveHit(i)}
                    className={`block w-full px-2 py-1 text-left text-[11px] ${
                      i === activeHit ? "bg-elevated" : ""
                    }`}
                  >
                    <span className="block truncate text-fg">
                      {featureName(h.name)}
                    </span>
                    <span className="block truncate text-[10px] text-muted">
                      {h.kind === "plant"
                        ? `Power plant · ${h.sub}`
                        : `Grid station · ${h.sub}`}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {query.trim().length >= 2 && hits.length === 0 && (
            <p className="mt-1 rounded-md border border-line bg-panel/95 px-2 py-1.5 text-[11px] text-muted backdrop-blur-sm">
              No plant or station by that name.
            </p>
          )}
        </div>
      )}
      {status !== "ready" && (
        <div className="pointer-events-none absolute inset-0 z-[5] grid place-items-center px-6 text-center">
          {status === "loading" ? (
            <span className="flex items-center gap-2 text-sm text-muted">
              <Loader2 className="h-4 w-4 animate-spin" />
              Initializing map…
            </span>
          ) : (
            <span className="flex items-center gap-2 text-sm text-muted">
              <AlertTriangle className="h-4 w-4 text-warn" />
              Map couldn&apos;t load. Check your internet connection, then reload.
            </span>
          )}
        </div>
      )}
    </>
  );
}
