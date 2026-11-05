"use client";

import Link from "@/components/i18n/link";
import { applyLabelLanguage } from "./basemap-labels";
import "maplibre-gl/dist/maplibre-gl.css";
import maplibregl from "maplibre-gl";

import { addDisputedDepiction } from "./disputed-layer";
import { useEffect, useRef, useState } from "react";
import {
  Loader2,
  X,
  Wind,
  Sun,
  BatteryCharging,
  Ban,
  MapPin,
  Info,
} from "lucide-react";
import { API_BASE } from "@/lib/api";
import { useIsNarrow } from "./use-narrow";

/* "Where to build" - click anywhere, get the siting engine's verdict for that
   10 km cell. Scores are precomputed by analysis/siting_engine.py from open
   data (GSA solar, GWA wind, WDPA protected areas, IRENA 2024 costs) and
   served by /site-score; this view only renders them. */

const STYLE = "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";
const PK_BOUNDS: [[number, number], [number, number]] = [
  [60.5, 23.0],
  [78.0, 37.5],
];

/* ── API types ──────────────────────────────────────────────────────────── */

interface SiteOption {
  composite_score: number | null;
  percentile: number | null;
  firm_factor: number | null;
  resource_score: number | null;
  grid_score: number | null;
  cost_score: number | null;
  capex_usd_per_mw: number | null;
  conn_cost_per_mw_usd: number | null;
  cost_per_firm_mw_usd: number | null;
  annual_mwh_per_mw: number | null;
  evening_mwh_cost_usd: number | null;
  ref_100mw_annual_gwh: number | null;
  ref_100mw_peak_mw: number | null;
  saturation_factor: number | null;
  excluded: boolean;
  constraints: string[];
  wind_regime: string | null;
}

interface SiteScore {
  flood_2022?: boolean;
  flood_share_2022?: number;
  cell: { lat: number; lon: number; province: string; district: string | null };
  verdict: string;
  winning_score: number | null;
  options: Record<string, SiteOption>;
  grid_access: {
    substation: string;
    substation_kv: number;
    distance_km: number;
  };
  slope: {
    slope_deg: number | null;
    dem_present: boolean;
    exclusion_applied: boolean;
  };
}

interface TopCell {
  lat: number;
  lon: number;
  province: string;
  district: string | null;
  nearest_city: string;
  score: number;
  firm_factor: number;
  grid_km_to_substation: number;
  substation: string;
  cost_per_firm_mw_usd: number | null;
  percentile: number | null;
  ref_100mw_annual_gwh: number | null;
  ref_100mw_peak_mw: number | null;
}

interface Top10 {
  top10: Record<string, TopCell[]>;
}

/* ── labels & copy ──────────────────────────────────────────────────────── */

const TECH_LABEL: Record<string, string> = {
  wind: "Wind",
  solar: "Solar",
  solar_plus_storage: "Solar + storage",
};
const TECH_ICON: Record<string, typeof Wind> = {
  wind: Wind,
  solar: Sun,
  solar_plus_storage: BatteryCharging,
};
/* firm at 23:00: solar's zero is measured (FY25 top-10 hours); the wind
   binding CF and the 4h/6h storage factor are derived. */
const FIRM_LABEL: Record<string, string> = {
  wind: "derived",
  solar: "measured",
  solar_plus_storage: "derived",
};

function money(usd: number): string {
  return usd >= 1e6 ? `$${(usd / 1e6).toFixed(1)}M` : `$${Math.round(usd / 1e3)}k`;
}

/* Plain-language pills. Full engine sentence stays as the hover title so
   nothing is lost; the analytical version lives in the expander. */
function plainTag(c: string): string | null {
  if (c.startsWith("hard exclusion: slope")) return "steep terrain";
  if (c.startsWith("hard exclusion: WDPA")) return "protected area: no building";
  if (c.includes("consultation required")) return "protected area: consultation needed";
  if (c.includes("coincidence unverified")) return "evening wind pattern unverified here";
  if (c.includes("headroom exhausted")) return "no room for more bare solar";
  if (c.includes("does not serve the evening peak")) return null; // said by the row itself
  return c.length > 42 ? c.slice(0, 40) + "…" : c;
}

/* One plain phrase per option row (layer 2) - no term names, no decimals. */
function optionPhrase(key: string, opt: SiteOption): string {
  if (opt.excluded) return "can't be built here";
  if (key === "solar") return "doesn't generate at 11pm";
  if (key === "solar_plus_storage") return "battery covers the evening peak";
  if (opt.wind_regime === "measured_corridor") return "delivers at the evening peak";
  if ((opt.firm_factor ?? 0) < 0.15) return "barely blows at 11pm";
  return "evening output unverified here";
}

/* Plain words for the hard-exclusion reasons (layer 1, excluded verdicts). */
function exclusionWords(options: Record<string, SiteOption>): string {
  const cs = Object.values(options).flatMap((o) => o.constraints);
  const parts: string[] = [];
  if (cs.some((c) => c.startsWith("hard exclusion: slope")))
    parts.push("the terrain is too steep to build on");
  if (cs.some((c) => c.startsWith("hard exclusion: WDPA")))
    parts.push("this is a protected area");
  return parts.join(" and ") || "a hard exclusion applies here";
}

/* One-paragraph cost explainer, adapted to the option's own numbers. */
function costExplainer(key: string, opt: SiteOption): string {
  const firmPct = Math.round((opt.firm_factor ?? 0) * 100);
  const cost =
    opt.cost_per_firm_mw_usd != null ? money(opt.cost_per_firm_mw_usd) : "-";
  const tech = (TECH_LABEL[key] ?? key).toLowerCase();
  return (
    "Pakistan's grid runs short at 11pm, when solar is off. This number is " +
    "what it costs to get one megawatt that is actually producing at that " +
    "hour: build cost plus grid connection, divided by the share of capacity " +
    `still running at 11pm. Example: ${tech} here delivers ${firmPct}% of its ` +
    `capacity at 11pm, so a ${cost} price tag per useful MW. The same money ` +
    "at a weak site buys far less 11pm power."
  );
}

function terrainWord(slopeDeg: number | null): string | null {
  if (slopeDeg == null) return null;
  if (slopeDeg < 2) return "flat terrain";
  if (slopeDeg < 5) return "gently sloped";
  return "steep terrain";
}

/* Percentile -> grade word. topPct = how deep into the national ranking. */
function gradeOf(percentile: number | null): "Strong" | "Good" | "Fair" | "Weak" {
  if (percentile == null) return "Weak";
  const topPct = 100 - percentile;
  if (topPct <= 10) return "Strong";
  if (topPct <= 35) return "Good";
  if (topPct <= 70) return "Fair";
  return "Weak";
}

function topPctLabel(percentile: number): string {
  return `top ${Math.max(1, Math.round(100 - percentile))}%`;
}

/* Layer-1 sentence: what helps and what hurts, built from the terms.
   The protected-area note appears here once, not as per-option pills. */
function helpsHurtsSentence(score: SiteScore, winner: SiteOption): string {
  const helps: string[] = [];
  const hurts: string[] = [];
  const km = Math.round(score.grid_access.distance_km);
  const res = winner.resource_score ?? 0;
  const sunWord = score.verdict === "wind" ? "Strong wind" : "Strong sun";
  if (res >= 0.7) helps.push(sunWord);
  else if (res >= 0.45) helps.push(sunWord.replace("Strong", "Decent"));
  const t = terrainWord(score.slope.slope_deg);
  if (t === "flat terrain") helps.push("flat land");
  if ((winner.grid_score ?? 0) >= 0.8) helps.push("the grid is close by");
  if (km > 30)
    hurts.push(`the ${km} km grid connection is the main cost`);
  if (
    score.verdict === "wind" &&
    winner.wind_regime !== "measured_corridor"
  )
    hurts.push("its evening output is unverified here");
  if (score.verdict === "solar_plus_storage" && helps.length === 0)
    helps.push("a battery that covers the evening peak");
  const helpTxt = helps.length ? helps.join(" and ") : "A workable site";
  let s = hurts.length ? `${helpTxt}; ${hurts.join("; ")}.` : `${helpTxt}.`;
  s = s.charAt(0).toUpperCase() + s.slice(1);
  const protectedNote = Object.values(score.options).some((o) =>
    o.constraints.some((c) => c.includes("consultation required"))
  );
  if (protectedNote) s += " Protected area: consultation needed.";
  return s;
}

/* ── component ──────────────────────────────────────────────────────────── */

export function SitingView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const narrow = useIsNarrow();

  const [score, setScore] = useState<SiteScore | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [top10, setTop10] = useState<Top10 | null>(null);
  const [tab, setTab] = useState<string>("wind");
  const [costInfoFor, setCostInfoFor] = useState<string | null>(null);
  const [showAllTop, setShowAllTop] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);

  function say(msg: string) {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  }

  async function fetchScore(lat: number, lon: number) {
    setBusy(true);
    try {
      const res = await fetch(
        `${API_BASE}/site-score?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`
      );
      if (res.status === 404) {
        say("Pick a point on land. The siting grid covers onshore Pakistan.");
        setScore(null);
        markerRef.current?.remove();
        return;
      }
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        console.error(`[api] /site-score failed: HTTP ${res.status}`, body);
        say(
          res.status === 429
            ? "A few too many clicks at once. Wait a moment and try again."
            : `The siting service hit a server error (HTTP ${res.status}). Try again.`
        );
        return;
      }
      const data = (await res.json()) as SiteScore;
      setScore(data);
      if (narrow) setSheetOpen(true);
      const map = mapRef.current;
      if (map) {
        markerRef.current?.remove();
        markerRef.current = new maplibregl.Marker({ color: "#E8A13C" })
          .setLngLat([lon, lat])
          .addTo(map);
      }
    } catch (e) {
      console.error("[api] /site-score network failure:", e);
      say("Cannot reach the siting service. The backend may be starting up.");
    } finally {
      setBusy(false);
    }
  }

  const [mapFailed, setMapFailed] = useState(false);

  /* map */
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: STYLE,
        bounds: PK_BOUNDS,
        fitBoundsOptions: { padding: 28 },
        minZoom: 4.55,
        maxBounds: [
          [54.0, 18.5],
          [84.5, 41.5],
        ],
        attributionControl: false,
      });
    } catch (e) {
      // WebGL unavailable (old hardware, headless browsers). Keep the panel
      // alive: the top-sites list still works without the map.
      console.error("siting map could not initialise:", e);
      setMapFailed(true);
      return;
    }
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
      // basemap place labels stay in English at every zoom
      applyLabelLanguage(map);
      try {
        const [provinces, mask, kashmir] = await Promise.all([
          fetch("/data/provinces.geojson").then((r) => r.json()),
          fetch("/data/pk_mask.geojson").then((r) => r.json()),
          fetch("/data/kashmir_region.geojson")
            .then((r) => r.json())
            .catch(() => null),
        ]);
        map.addSource("provinces", { type: "geojson", data: provinces });
        map.addLayer({
          id: "province-borders",
          type: "line",
          source: "provinces",
          paint: { "line-color": "#9AA5B1", "line-width": 0.8 },
        });
        map.addSource("pk-mask", { type: "geojson", data: mask });
        map.addLayer({
          id: "pk-mask",
          type: "fill",
          source: "pk-mask",
          paint: { "fill-color": "#F5F5F2", "fill-opacity": 0.72 },
        });
        /* Above the mask, for the reason given in disputed-layer.ts. Nothing on
           this view is sited here: the siting grid covers ground we have data
           for, and this region is drawn precisely because we do not. */
        addDisputedDepiction(map, kashmir, {
          fillColor: "#E7E9E6",
          fillOpacity: 0.55,
        });
      } catch (e) {
        console.error("siting map layers failed to load:", e);
      }
    });
    map.on("click", (e) => {
      fetchScore(e.lngLat.lat, e.lngLat.lng);
    });
    return () => {
      markerRef.current?.remove();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* national top-10 (precomputed) */
  useEffect(() => {
    fetch(`${API_BASE}/site-top10`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setTop10(d as Top10))
      .catch((e) => console.error("[api] /site-top10 failed:", e));
  }, []);

  function flyTo(c: TopCell) {
    mapRef.current?.flyTo({ center: [c.lon, c.lat], zoom: 8.2, speed: 1.6 });
    fetchScore(c.lat, c.lon);
    if (narrow) setListOpen(false);
  }

  /* Bare solar is not offered as an option here. It delivers 0 MW at 11pm
     in all 8,200 cells, so its score is 0 and its cost per delivered MW is
     undefined everywhere: a row that can never win, priced on a metric it
     cannot answer. The finding is not dropped, since it is the reason the
     storage option exists; it is stated once under the options instead of
     being re-derived on every card. */
  const ranked = score
    ? Object.entries(score.options)
        .filter(([key]) => key !== "solar")
        .sort((a, b) => (b[1].composite_score ?? 0) - (a[1].composite_score ?? 0))
    : [];
  const excludedVerdict = score?.verdict === "excluded";
  const winner = score && !excludedVerdict ? score.options[score.verdict] : null;
  /* A weighted-product composite under ~0.15 means every term is weak - the
     "winner" is just the least-bad option, and the header should say so
     instead of announcing a recommendation. */
  const winnerGrade = winner ? gradeOf(winner.percentile) : "Weak";
  const marginal =
    !excludedVerdict &&
    ((score?.winning_score != null && score.winning_score < 0.15) ||
      winnerGrade === "Weak");
  // constraints shared by ALL options say nothing option-specific - they move
  // to the header sentence (protected area) or are dropped from the rows
  const sharedConstraints = score
    ? Object.values(score.options)
        .map((o) => new Set(o.constraints))
        .reduce((a, b) => new Set(Array.from(a).filter((c) => b.has(c))))
    : new Set<string>();
  const maxComp = Math.max(
    0,
    ...ranked.map(([, o]) => o.composite_score ?? 0)
  );
  // national best cost per delivered MW, for the "5x pricier" translation line
  const natBestCost = (() => {
    if (!top10) return null;
    let m = Infinity;
    for (const list of Object.values(top10.top10))
      for (const c of list)
        if (c.cost_per_firm_mw_usd != null) m = Math.min(m, c.cost_per_firm_mw_usd);
    return Number.isFinite(m) ? m : null;
  })();

  return (
    <div className="absolute inset-0">
      <div ref={containerRef} className="h-full w-full" />
      {mapFailed && (
        <div className="absolute inset-0 z-[5] flex items-center justify-center p-6 text-center text-sm text-muted">
          The map needs WebGL, which this browser has disabled. The national
          top-sites list below still works.
        </div>
      )}

      {/* explainer strip */}
      <div className="pointer-events-none absolute left-1/2 top-12 z-10 w-[min(94%,540px)] -translate-x-1/2 rounded-md border border-line bg-panel/85 px-3 py-1.5 text-center text-[11px] leading-snug text-muted backdrop-blur-sm sm:top-3 sm:left-3 sm:w-[300px] sm:translate-x-0 sm:text-left">
        Ranked by what a megawatt delivers at 11pm, the hour Pakistan&apos;s
        grid actually runs short, not by resource quality alone. Click anywhere
        to score a site.
      </div>

      {busy && (
        <div className="absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 rounded-md bg-panel/90 p-2">
          <Loader2 className="h-5 w-5 animate-spin text-amber" />
        </div>
      )}

      {/* toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="absolute bottom-6 left-1/2 z-30 -translate-x-1/2 rounded-md border border-line bg-panel/95 px-3 py-2 text-xs text-fg shadow-md backdrop-blur-sm"
        >
          {toast}
        </div>
      )}

      {/* verdict card: floating panel on desktop, bottom sheet on phones */}
      {score && (!narrow || sheetOpen) && (
        <div
          className={
            narrow
              ? "absolute inset-x-0 bottom-0 z-30 max-h-[68%] overflow-y-auto rounded-t-xl border-t border-line bg-panel/95 p-3 backdrop-blur-sm"
              : "panel absolute right-3 top-14 z-10 max-h-[calc(100%-80px)] w-[330px] overflow-y-auto p-3"
          }
        >
          {/* ── layer 1: the verdict ─────────────────────────────────── */}
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              {excludedVerdict ? (
                <Ban className="h-5 w-5 shrink-0 text-danger" strokeWidth={1.75} />
              ) : marginal ? (
                <MapPin className="h-5 w-5 shrink-0 text-muted" strokeWidth={1.75} />
              ) : (
                (() => {
                  const Icon = TECH_ICON[score.verdict] ?? MapPin;
                  return <Icon className="h-5 w-5 shrink-0 text-amber" strokeWidth={1.75} />;
                })()
              )}
              <div>
                <div className="font-display text-base font-bold leading-tight text-fg">
                  {excludedVerdict
                    ? "Not buildable here"
                    : marginal
                    ? "A weak site"
                    : `${winnerGrade} ${(
                        TECH_LABEL[score.verdict] ?? score.verdict
                      ).toLowerCase()} site${
                        winner?.percentile != null
                          ? `, ${topPctLabel(winner.percentile)} in Pakistan`
                          : ""
                      }`}
                </div>
                <div className="text-[11px] text-muted">
                  {score.cell.district ?? "-"} ({score.cell.province}) ·{" "}
                  {score.cell.lat.toFixed(2)}°N {score.cell.lon.toFixed(2)}°E
                </div>
              </div>
            </div>
            <button
              onClick={() => (narrow ? setSheetOpen(false) : setScore(null))}
              aria-label="Close verdict card"
              className="rounded p-1 text-muted hover:text-fg"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <p className="mt-2 text-xs leading-relaxed text-fg">
            {excludedVerdict
              ? `Not buildable: ${exclusionWords(score.options)}.`
              : marginal
              ? "Better options exist elsewhere. See the national top sites."
              : winner
              ? helpsHurtsSentence(score, winner)
              : ""}
          </p>

          {/* context line: grid + terrain in one breath */}
          <p className="mt-1 text-[11px] text-muted">
            {Math.round(score.grid_access.distance_km)} km from{" "}
            {score.grid_access.substation}
            {terrainWord(score.slope.slope_deg)
              ? ` · ${terrainWord(score.slope.slope_deg)}`
              : ""}
            {score.flood_2022 && (
              <span className="text-[#3E7FA8]"> · stood in the 2022 floods</span>
            )}
          </p>

          {/* ── layer 2: the three options, ranked ───────────────────── */}
          <div className="mt-3 space-y-2">
            {ranked.map(([key, opt]) => {
              const Icon = TECH_ICON[key] ?? MapPin;
              const isWinner = !excludedVerdict && !marginal && key === score.verdict;
              const rel =
                maxComp > 0 && (opt.composite_score ?? 0) > 0
                  ? Math.max(0.05, (opt.composite_score ?? 0) / maxComp)
                  : 0;
              const noPeak = opt.cost_per_firm_mw_usd == null;
              const needMw =
                opt.firm_factor && opt.firm_factor > 0
                  ? Math.ceil(1 / opt.firm_factor)
                  : null;
              const pricey =
                opt.cost_per_firm_mw_usd != null &&
                natBestCost != null &&
                opt.cost_per_firm_mw_usd > 5 * natBestCost;
              // keep only option-SPECIFIC pills; shared ones (protected area)
              // are said once in the header sentence
              const pills = opt.constraints
                .filter((c) => !sharedConstraints.has(c))
                .map((c) => ({ c, tag: plainTag(c) }))
                .filter((x): x is { c: string; tag: string } => x.tag != null);
              const isVerdictWinner =
                !excludedVerdict && key === score.verdict && !marginal;
              return (
                <div
                  key={key}
                  className={`rounded-md border p-2 ${
                    isWinner ? "border-amber/50 bg-amber/5" : "border-line"
                  } ${opt.excluded || noPeak ? "opacity-60" : ""}`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-1.5 font-semibold text-fg">
                      <Icon className="h-3.5 w-3.5 text-muted" />
                      {TECH_LABEL[key]}
                    </span>
                    {!noPeak && (
                      <span className="relative flex shrink-0 items-center gap-1">
                        <span
                          className="num text-[11px] text-fg"
                          title="Cost per firm (delivered) MW at the 11pm binding hour. Technology cost for this wind/solar regime; installed capacity scales linearly."
                        >
                          {money(opt.cost_per_firm_mw_usd!)}{" "}
                          <span className="text-muted">
                            per MW that shows up at 11pm
                          </span>
                        </span>
                        <button
                          onClick={() =>
                            setCostInfoFor(costInfoFor === key ? null : key)
                          }
                          aria-expanded={costInfoFor === key}
                          aria-label="What does this cost mean?"
                          className="rounded p-0.5 text-muted hover:text-fg"
                        >
                          <Info className="h-3 w-3" />
                        </button>
                        {/* desktop: small popover anchored to the row;
                            phones: rendered inline below instead */}
                        {costInfoFor === key && !narrow && (
                          <span className="absolute right-0 top-6 z-20 w-64 rounded-md border border-line bg-panel p-2 text-[10px] font-normal normal-case leading-snug text-fg shadow-md">
                            {costExplainer(key, opt)}
                          </span>
                        )}
                      </span>
                    )}
                  </div>
                  {costInfoFor === key && narrow && (
                    <p className="mt-1.5 rounded-md border border-line bg-elevated p-2 text-[10px] leading-snug text-fg">
                      {costExplainer(key, opt)}
                    </p>
                  )}
                  <div className="mt-1.5 h-1.5 rounded-full bg-line/40">
                    <div
                      className={`h-1.5 rounded-full ${
                        isWinner ? "bg-amber" : "bg-muted/60"
                      }`}
                      style={{ width: `${rel * 100}%` }}
                    />
                  </div>
                  <div className="mt-1 text-[11px] text-muted">
                    {optionPhrase(key, opt)}
                  </div>
                  {isVerdictWinner &&
                    opt.ref_100mw_annual_gwh != null &&
                    opt.ref_100mw_peak_mw != null && (
                      <p className="num mt-1 text-[11px] text-fg">
                        100 MW here ≈ {Math.round(opt.ref_100mw_annual_gwh)}{" "}
                        GWh/yr, {Math.round(opt.ref_100mw_peak_mw)} MW at the
                        11pm peak.
                      </p>
                    )}
                  {pricey && needMw != null && (
                    <p className="mt-1 text-[10px] leading-snug text-amber">
                      Would need {needMw} MW installed to deliver 1 MW at peak.
                    </p>
                  )}
                  {pills.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {pills.map(({ c, tag }) => (
                        <span key={c} title={c} className="pill !py-0.5 !text-[9px]">
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <p className="mt-2 text-[11px] leading-snug text-muted">
            Solar on its own is not listed: it produces nothing at 11pm
            anywhere in Pakistan, which is the whole reason the battery
            option is here.
          </p>

          {/* ── layer 3: the analytical view, collapsed ──────────────── */}
          <details className="mt-3 rounded-md border border-line">
            <summary className="cursor-pointer select-none px-2 py-1.5 text-[11px] font-semibold text-muted hover:text-fg">
              How this is scored
            </summary>
              {score.flood_2022 && (
                <p className="mb-1.5 text-[10px] leading-snug text-faint">
                  Flood penalty: this cell stood in the UNOSAT-mapped 2022
                  water ({Math.round((score.flood_share_2022 ?? 0) * 100)}% of
                  its area), so every option here is scored down by up to 25%
                  in proportion - a penalty, not an exclusion.
                </p>
              )}
            <div className="space-y-2 border-t border-line p-2">
              {ranked.map(([key, opt]) => (
                <div key={key}>
                  <div className="flex items-center justify-between text-[11px] font-semibold text-fg">
                    <span>{TECH_LABEL[key]}</span>
                    <span className="num text-muted">
                      composite{" "}
                      {opt.excluded || opt.composite_score == null
                        ? "-"
                        : opt.composite_score.toFixed(3)}
                    </span>
                  </div>
                  <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px]">
                    <div className="flex items-baseline justify-between">
                      <span className="text-muted">Firm at 23:00</span>
                      <span className="num text-fg">
                        {(opt.firm_factor ?? 0).toFixed(2)}
                        <span className="ml-1 text-[9px] uppercase tracking-wide text-faint">
                          {FIRM_LABEL[key]}
                        </span>
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between">
                      <span className="text-muted">Resource</span>
                      <span className="num text-fg">
                        {opt.resource_score == null
                          ? "-"
                          : opt.resource_score.toFixed(2)}
                        <span className="ml-1 text-[9px] uppercase tracking-wide text-faint">
                          derived
                        </span>
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between">
                      <span className="text-muted">Grid access</span>
                      <span className="num text-fg">
                        {opt.grid_score == null ? "-" : opt.grid_score.toFixed(2)}
                        <span className="ml-1 text-[9px] uppercase tracking-wide text-faint">
                          derived
                        </span>
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between">
                      <span className="text-muted">Cost / firm MW</span>
                      {opt.cost_per_firm_mw_usd == null ? (
                        <span className="text-amber">no evening service</span>
                      ) : (
                        <span className="num text-fg">
                          {money(opt.cost_per_firm_mw_usd)}
                          <span className="ml-1 text-[9px] uppercase tracking-wide text-faint">
                            estimated
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              <p className="text-[10px] leading-snug text-faint">
                Weighted product: firm 0.4 · resource 0.25 · grid 0.2 · cost
                0.15. Sources: GSA solar, GWA wind, WDPA protected areas,
                Copernicus GLO-90 slope, IRENA 2024 costs, on a 10 km grid.{" "}
                <Link href="/methodology" className="underline hover:text-fg">
                  Full methodology
                </Link>
              </p>
            </div>
          </details>
        </div>
      )}

      {/* national top sites */}
      {top10 && (!narrow || listOpen) && (
        <div
          className={
            narrow
              ? "absolute inset-x-0 bottom-0 z-20 max-h-[58%] overflow-y-auto rounded-t-xl border-t border-line bg-panel/95 p-3 backdrop-blur-sm"
              : "panel absolute bottom-3 left-3 z-10 w-[300px] p-2"
          }
        >
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              National top sites
            </span>
            {narrow && (
              <button
                onClick={() => setListOpen(false)}
                aria-label="Close top sites"
                className="rounded p-1 text-muted"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <div className="mt-1.5 flex gap-0.5 rounded-md bg-elevated p-0.5">
            {Object.keys(top10.top10)
              .filter((k) => k !== "solar")
              .map((k) => (
              <button
                key={k}
                onClick={() => {
                  setTab(k);
                  setShowAllTop(false);
                }}
                aria-pressed={tab === k}
                className={`flex-1 rounded px-1.5 py-1 text-[10px] font-semibold ${
                  tab === k ? "bg-amber/15 text-amber" : "text-muted hover:text-fg"
                }`}
              >
                {TECH_LABEL[k]}
              </button>
            ))}
          </div>
          {/* Ranked by composite (list order). Stats read as sentences so the
              metric explains itself; the grade word is stated once in the
              header when every visible row shares it, per-row otherwise.
              Capped at 5 rows so laptop screens keep the map. */}
          {(() => {
            const visible = (top10.top10[tab] ?? []).slice(
              0,
              showAllTop ? undefined : 5
            );
            const grades = visible.map((c) => gradeOf(c.percentile));
            const uniform =
              grades.length > 0 && grades.every((g) => g === grades[0]);
            return (
              <>
                <p className="mt-1 px-1 text-[10px] leading-snug text-faint">
                  Where 100 MW built buys the most power at 11pm, the hour
                  Pakistan runs short.
                  {uniform && (
                    <span className="font-semibold text-muted">
                      {" "}
                      All {grades[0].toLowerCase()} sites.
                    </span>
                  )}
                </p>
                <ul className="mt-1 divide-y divide-line/60">
                  {visible.map((c, i) => (
                    <li key={`${c.lat},${c.lon}`}>
                      <button
                        onClick={() => flyTo(c)}
                        className="w-full px-1 py-1.5 text-left text-[11px] hover:bg-elevated"
                      >
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="truncate font-medium text-fg">
                            {i + 1}.{" "}
                            {!uniform && c.percentile != null && (
                              <span className="font-semibold">
                                {gradeOf(c.percentile)} ·{" "}
                              </span>
                            )}
                            {c.district ?? c.nearest_city}, {c.province}
                          </span>
                          <span className="num shrink-0 text-muted">
                            {Math.round(c.grid_km_to_substation)} km from the
                            grid
                          </span>
                        </span>
                        <span className="mt-0.5 block text-muted">
                          {`Delivers ${Math.round(
                            c.firm_factor * 100
                          )} of every 100 MW at the 11pm peak`}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            );
          })()}
          {(top10.top10[tab] ?? []).length > 5 && (
            <button
              onClick={() => setShowAllTop((s) => !s)}
              className="mt-1 w-full rounded px-1 py-1 text-center text-[10px] font-semibold text-muted hover:text-fg"
            >
              {showAllTop
                ? "Show fewer"
                : `Show all ${(top10.top10[tab] ?? []).length}`}
            </button>
          )}
        </div>
      )}

      {/* phone: buttons to reopen the sheets */}
      {narrow && (
        <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 gap-2">
          {score && !sheetOpen && (
            <button
              onClick={() => setSheetOpen(true)}
              className="rounded-full border border-line bg-panel/90 px-3 py-1.5 text-[11px] font-semibold text-fg backdrop-blur-sm"
            >
              Verdict
            </button>
          )}
          {top10 && !listOpen && !sheetOpen && (
            <button
              onClick={() => setListOpen(true)}
              className="rounded-full border border-line bg-panel/90 px-3 py-1.5 text-[11px] font-semibold text-fg backdrop-blur-sm"
            >
              Top sites
            </button>
          )}
        </div>
      )}
    </div>
  );
}
