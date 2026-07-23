"use client";

import { useEffect, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import {
  Sun,
  Wind,
  BatteryCharging,
  Cable,
  PowerOff,
  TrendingUp,
  Layers,
  Lock,
  X,
  Loader2,
  ChevronRight,
  Thermometer,
} from "lucide-react";
import type { Selection } from "./grid-map";
import { ScenarioForm, type ToolId } from "./scenario-form";
import { ScenarioResults } from "./scenario-results";
import { ScenarioHistory, type HistoryEntry } from "./scenario-history";
import { TempSlider } from "./temp-slider";
import { InfoTip } from "./info-tip";
import { PageCaveat } from "@/components/page-caveat";
import {
  postScenario,
  type CorridorRow,
  type CorridorStressStatic,
  type ScenarioRequest,
  type ScenarioResponse,
  type ZoneBalance,
} from "@/lib/api";

/* Maps render client-side only (MapLibre needs the browser) */
const DemandMap = dynamic(
  () => import("./demand-map").then((m) => m.DemandMap),
  { ssr: false }
);
const ForecastView = dynamic(
  () => import("./forecast-view").then((m) => m.ForecastView),
  { ssr: false }
);
const GridMap = dynamic(() => import("./grid-map").then((m) => m.GridMap), {
  ssr: false,
  loading: () => (
    <div className="absolute inset-0 grid place-items-center">
      <span className="flex items-center gap-2 text-sm text-muted">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading grid…
      </span>
    </div>
  ),
});

/* ── config ──────────────────────────────────────────────────────────────── */

// Map layers — plain names up front; the technical bit (voltage · source) rides
// in `tip`. `group` buckets them; `advanced` rows hide behind a "More lines"
// disclosure. IDs are unchanged (the map keys off them).
const LAYER_GROUPS = ["Generation", "Analysis", "Power lines", "Stations", "Estimated"] as const;

const LAYERS = [
  { id: "plants",      group: "Generation",  label: "Power plants",              tip: "Every generating station, coloured by fuel · 231 plants", swatch: "#E8A13C", count: 231,   estimated: false, advanced: false },
  { id: "provinces",   group: "Analysis",    label: "Supply vs demand by province", tip: "Modelled: does each province make enough power for its own demand? Red = short, green = spare.", swatch: "#B23A2E", count: 5,  estimated: true,  advanced: false },
  { id: "corridor",    group: "Analysis",    label: "Congested power routes",    tip: "Where the power that needs to move between regions gets close to what the lines can carry.", swatch: "#2E9E8B", count: 7, estimated: false, advanced: false },
  { id: "ntdc500",     group: "Power lines", label: "Main grid lines",           tip: "500 kV — the highest-voltage national backbone · NTDC", swatch: "#B23A2E", count: 73,    estimated: false, advanced: false },
  { id: "ntdc220",     group: "Power lines", label: "High-voltage lines",        tip: "220 kV · NTDC", swatch: "#C47E25", count: 115,   estimated: false, advanced: false },
  { id: "132",         group: "Power lines", label: "Regional lines",            tip: "132 kV · OpenStreetMap", swatch: "#5E7C8E", count: 1388,  estimated: false, advanced: false },
  { id: "66",          group: "Power lines", label: "Local lines",               tip: "66 kV · OpenStreetMap", swatch: "#6F8F6A", count: 123,   estimated: false, advanced: false },
  { id: "ntdcPlanned", group: "Power lines", label: "Planned & under construction", tip: "New lines being built or proposed, incl. 765 kV · NTDC", swatch: "#8A4FA8", count: 70, estimated: false, advanced: false },
  { id: "osmhv",       group: "Power lines", label: "Other mapped lines",        tip: "500/220 kV from OpenStreetMap (older/overlapping records)", swatch: "#B6AE9C", count: 522,   estimated: false, advanced: true  },
  { id: "unknown",     group: "Power lines", label: "Unlabelled lines",          tip: "Voltage not tagged in the source · OpenStreetMap", swatch: "#B6AE9C", count: 1891,  estimated: false, advanced: true  },
  { id: "subs",        group: "Stations",    label: "Substations",               tip: "Grid stations where voltage is stepped up/down · NTDC (named)", swatch: "#46586A", count: 128,   estimated: false, advanced: false },
  { id: "stations",    group: "Stations",    label: "Demand stations",           tip: "Grid stations serving measured or modelled demand, sized by peak MW (MTLF spatial layer). Largest show at national zoom; zoom in for the rest.", swatch: "#4A7AA5", count: 1658, estimated: true, advanced: false },
  { id: "mv",          group: "Estimated",   label: "Estimated local wiring",    tip: "Rough guess of small local lines from satellite + population data (gridfinder). Visual only — never used in any calculation.", swatch: "#A082D2", count: 78086, estimated: true,  advanced: false },
];

// Tools wired to the engine. battery/line stay disabled — engine has no battery
// fuel type and cannot model line additions (no AC power-flow).
const SCENARIO_TOOLS = [
  { id: "solar",   label: "Add a solar farm",     icon: Sun,            live: true  },
  { id: "wind",    label: "Add a wind farm",      icon: Wind,           live: true  },
  { id: "battery", label: "Add battery storage",  icon: BatteryCharging, live: false },
  { id: "line",    label: "Add a power line",     icon: Cable,         live: false },
  { id: "retire",  label: "Close a power plant",  icon: PowerOff,      live: true  },
  { id: "demand",  label: "Add electricity demand", icon: TrendingUp,  live: true  },
] as const;

const KPIS = [
  { value: "48,316", unit: "MW", label: "Total power capacity", note: "measured", tip: "Combined maximum output of every plant in the model." },
  { value: "99.5",   unit: "%",  label: "Main grid mapped",     note: "measured", tip: "Share of the national high-voltage backbone captured in the model (NTDC GIS)." },
  { value: "3,887",  unit: "",   label: "Connection points",    note: "measured", tip: "Substations / network buses represented in the model." },
  { value: "2.13",   unit: "%",  label: "Demand-forecast error", note: "test set", tip: "How far off the demand model is on average, on data it never trained on (MAPE). Lower is better." },
];

/* ── component ───────────────────────────────────────────────────────────── */

export function ExploreConsole() {
  const [selected, setSelected] = useState<Selection>(null);
  // Map mode: "grid" = the network view; "demand" = district demand
  // choropleth. Switching modes swaps the map rather than stacking layers.
  const [view, setView] = useState<"grid" | "demand" | "forecast">("grid");
  // Temp slider is a kept-but-demoted prototype (awaiting the DISCO demand
  // layer); collapsed by default and lazy-mounted only when opened.
  const [showSlider, setShowSlider] = useState(false);
  const [layers, setLayers]   = useState<Record<string, boolean>>({
    plants: true, provinces: true, corridor: true, ntdc500: true,
    ntdc220: true, ntdcPlanned: false, subs: true, stations: true,
    "132": true, "66": false, osmhv: false, unknown: false, mv: false,
  });

  // Scenario state
  const [activeTool, setActiveTool]   = useState<ToolId | null>(null);
  const [loading, setLoading]         = useState(false);
  const [result, setResult]           = useState<ScenarioResponse | null>(null);
  const [scenarioError, setScenarioError] = useState<string | null>(null);

  // In-session run history (compare tool). Newest first, capped.
  const [history, setHistory]         = useState<HistoryEntry[]>([]);
  const [shownRunId, setShownRunId]   = useState<number | null>(null);

  // Corridor stress state: static baseline (precomputed JSON) + live override
  // when a scenario result carries corridors_after from the backend.
  const [corridorStatic, setCorridorStatic] = useState<CorridorStressStatic | null>(null);
  const [corridorScenario, setCorridorScenario] = useState<string>("peak");
  const [corridorUseLive, setCorridorUseLive] = useState(true);

  useEffect(() => {
    fetch("/data/corridor_stress.json")
      .then((r) => r.json())
      .then(setCorridorStatic)
      .catch(() => setCorridorStatic(null));
  }, []);

  // Escape closes the floating asset inspector (modal-escape affordance)
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected]);

  const liveCorridors: CorridorRow[] | null =
    (corridorUseLive && result?.corridors_after) || null;
  const staticCorridors: CorridorRow[] | null =
    corridorStatic?.entries?.[corridorScenario]?.baseline?.corridors ?? null;
  const corridorData = liveCorridors ?? staticCorridors;

  // Province shading follows the same live-vs-baseline switch as corridors —
  // both come from the same engine result / static entry.
  const liveZones: ZoneBalance[] | null =
    (corridorUseLive && result?.zones_after) || null;
  const staticZones: ZoneBalance[] | null =
    corridorStatic?.entries?.[corridorScenario]?.baseline?.zones ?? null;
  const zoneData = liveZones ?? staticZones;

  // Peak available supply (national) for the temperature slider's gap line —
  // summed from the same static peak baseline the map already uses. Derived;
  // demand-side only (the slider never changes supply or provincial splits).
  const peakAvailMw = (() => {
    const zs = corridorStatic?.entries?.peak?.baseline?.zones;
    if (!zs?.length) return null;
    return zs.reduce((acc, z) => acc + (z.avail_mw ?? 0), 0);
  })();

  const toggle = (id: string) =>
    setLayers((prev) => ({ ...prev, [id]: !prev[id] }));

  function handleToolClick(id: ToolId) {
    // Toggle off if already selected
    setActiveTool((prev) => (prev === id ? null : id));
    setResult(null);
    setScenarioError(null);
  }

  async function handleScenarioSubmit(req: ScenarioRequest) {
    setLoading(true);
    setResult(null);
    setScenarioError(null);
    try {
      const res = await postScenario(req);
      setResult(res);
      setCorridorUseLive(true);   // new result takes over the corridor layer
      const entry: HistoryEntry = {
        id: Date.now(),
        at: new Date().toLocaleTimeString([], { hour12: false }),
        response: res,
      };
      setHistory((prev) => [entry, ...prev].slice(0, 12));
      setShownRunId(entry.id);
    } catch (err) {
      setScenarioError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  function clearResults() {
    setResult(null);
    setScenarioError(null);
    setShownRunId(null);
  }

  /** Reset — back to baseline: no scenario result, no active tool; the
      province shading and corridor colors fall back to the static baseline. */
  function resetToBaseline() {
    clearResults();
    setActiveTool(null);
    setCorridorUseLive(true);
  }

  function showRun(e: HistoryEntry) {
    setResult(e.response);
    setScenarioError(null);
    setCorridorUseLive(true);
    setShownRunId(e.id);
  }

  const setAllLayers = (on: boolean) =>
    setLayers(Object.fromEntries(LAYERS.map((l) => [l.id, on])));

  // One layer toggle row (the ⓘ + count sit outside the <label> so they don't
  // flip the checkbox). Reused for both the main list and the "More lines" group.
  const layerRow = (l: (typeof LAYERS)[number]) => (
    <li key={l.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-elevated">
      <label className="flex flex-1 cursor-pointer items-center gap-3 text-sm text-muted">
        <input
          type="checkbox"
          checked={!!layers[l.id]}
          onChange={() => toggle(l.id)}
          className="peer sr-only"
        />
        <span
          className="flex h-4 w-4 shrink-0 items-center justify-center rounded border border-line peer-checked:border-amber"
          aria-hidden="true"
        >
          <span
            className="h-2 w-2 rounded-[2px]"
            style={{ backgroundColor: layers[l.id] ? l.swatch : "transparent" }}
          />
        </span>
        <span className="flex-1 peer-checked:text-fg">{l.label}</span>
      </label>
      <InfoTip text={l.tip} />
      <span className="text-[11px] tabular-nums text-faint">{l.count.toLocaleString()}</span>
    </li>
  );

  return (
    <>
    <div className="mx-auto w-full max-w-[1760px] px-4 py-6 sm:px-6 lg:px-8">
      {/* ── Console header ──────────────────────────────────────────────── */}
      <div className="relative isolate mb-5 overflow-hidden rounded-2xl border border-white/10 bg-ink px-5 py-5 sm:px-7">
        <div aria-hidden="true" className="bg-contour-light pointer-events-none absolute inset-0 opacity-[0.05]" />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{ background: "radial-gradient(60% 140% at 0% 0%, rgba(249,115,22,0.16), transparent 60%)" }}
        />
        <div className="relative flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="font-sans text-xs font-semibold uppercase tracking-[0.2em] text-amber-light">
              Interactive map
            </span>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Grid explorer
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/70">
              See what powers Pakistan on one map, then try a change — add a
              plant or raise demand — and watch how supply and demand shift.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 font-sans text-[10px] font-semibold uppercase tracking-wider text-white/75">
            <span className="h-1.5 w-1.5 rounded-full bg-ok" />
            Built from open + permissioned NTDC grid data
          </span>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[300px_1fr] lg:gap-6 xl:grid-cols-[320px_1fr]">
        {/* ── Left: scenario toolkit (flagship — keep above the fold), then
               layers + corridor panel ─────────────────────────────────── */}
        <aside className="flex flex-col gap-5">
          {/* Try a change (what-if tools) */}
          <section className="panel p-5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-fg">
                Try a change
                <InfoTip text="What-if tools: add or remove something and see the effect on supply and demand. Nothing here changes the real grid." />
              </h2>
              <div className="flex items-center gap-2">
                {(result || scenarioError || activeTool) && (
                  <button
                    onClick={resetToBaseline}
                    className="rounded-md border border-line px-2 py-0.5 text-[11px] font-semibold text-muted transition-colors hover:bg-elevated hover:text-fg"
                    title="Undo — back to the normal grid"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            <ul className="mt-3 grid grid-cols-2 gap-2">
              {SCENARIO_TOOLS.map((t) => {
                const isActive   = activeTool === t.id;
                const isDisabled = !t.live;
                return (
                  <li key={t.id}>
                    <button
                      type="button"
                      disabled={isDisabled}
                      onClick={() =>
                        t.live && handleToolClick(t.id as ToolId)
                      }
                      aria-pressed={isActive}
                      title={
                        isDisabled
                          ? t.id === "battery"
                            ? "Battery storage isn't in the model yet"
                            : "Adding new power lines isn't supported yet"
                          : undefined
                      }
                      className={`flex w-full flex-col items-start gap-2 rounded-lg border p-3 text-left transition-colors ${
                        isDisabled
                          ? "cursor-not-allowed border-line bg-elevated opacity-50"
                          : isActive
                          ? "border-amber/60 bg-amber/10 text-fg shadow-glow"
                          : "border-line bg-elevated text-muted hover:border-amber/40 hover:bg-amber/5 hover:text-fg cursor-pointer"
                      }`}
                    >
                      <t.icon
                        className={`h-4 w-4 ${isDisabled ? "text-muted" : "text-amber"}`}
                        strokeWidth={1.75}
                      />
                      <span className="text-xs leading-tight">
                        {t.label}
                        {isDisabled && (
                          <span className="ml-1 text-[9px] text-faint">
                            <Lock className="inline h-2.5 w-2.5" />
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            {/* Inline form — appears when a tool is active */}
            {activeTool && (
              <ScenarioForm
                tool={activeTool}
                onSubmit={handleScenarioSubmit}
                loading={loading}
              />
            )}
          </section>

          {/* Map layers */}
          <section className="panel p-5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-fg">
                <Layers className="h-4 w-4 text-amber" strokeWidth={1.75} />
                Show on the map
              </h2>
              <div className="flex gap-1 text-[10px] font-semibold uppercase tracking-wider">
                <button
                  onClick={() => setAllLayers(true)}
                  className="rounded px-1.5 py-0.5 text-faint transition-colors hover:bg-elevated hover:text-fg"
                >
                  All
                </button>
                <span className="text-line">·</span>
                <button
                  onClick={() => setAllLayers(false)}
                  className="rounded px-1.5 py-0.5 text-faint transition-colors hover:bg-elevated hover:text-fg"
                >
                  None
                </button>
              </div>
            </div>

            <div className="mt-3 space-y-4">
              {LAYER_GROUPS.map((group) => {
                const rows = LAYERS.filter((l) => l.group === group && !l.advanced);
                const adv = LAYERS.filter((l) => l.group === group && l.advanced);
                if (rows.length === 0 && adv.length === 0) return null;
                return (
                  <div key={group}>
                    <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-faint">
                      {group}
                    </p>
                    <ul className="mt-1 space-y-0.5">{rows.map(layerRow)}</ul>
                    {adv.length > 0 && (
                      <details className="group/adv mt-0.5">
                        <summary className="flex cursor-pointer list-none items-center gap-1 px-2 py-1.5 text-[11px] font-medium text-amber hover:underline">
                          <ChevronRight className="h-3 w-3 transition-transform group-open/adv:rotate-90" />
                          More lines
                        </summary>
                        <ul className="mt-0.5 space-y-0.5">{adv.map(layerRow)}</ul>
                      </details>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Corridor stress panel */}
          {layers.corridor && (
            <section className="panel p-5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-sm font-semibold text-fg">
                  Congested power routes
                  <InfoTip text="How much power needs to move between regions compared with what the lines between them can carry. A route that's 'full' is near its limit and could bottleneck." />
                </h2>
                {liveCorridors ? (
                  <span className="pill bg-ok/10 text-ok border-ok/20">Your scenario</span>
                ) : (
                  <span className="pill">Typical day</span>
                )}
              </div>

              {liveCorridors && result ? (
                <div className="mt-2">
                  <p className="text-[11px] leading-snug text-muted">{result.action_desc}</p>
                  <button
                    onClick={() => setCorridorUseLive(false)}
                    className="mt-1 text-[11px] text-amber underline-offset-2 hover:underline"
                  >
                    Show a typical day instead
                  </button>
                </div>
              ) : (
                <div className="mt-2 flex gap-1">
                  {(corridorStatic?.scenarios ?? []).map((s) => (
                    <button
                      key={s.id}
                      onClick={() => setCorridorScenario(s.id)}
                      className={`rounded-full border px-2 py-0.5 text-[11px] capitalize transition-colors ${
                        corridorScenario === s.id
                          ? "border-amber bg-amber/10 text-fg"
                          : "border-line text-muted hover:bg-elevated"
                      }`}
                    >
                      {s.id.replace("_", " ")}
                    </button>
                  ))}
                </div>
              )}

              <ul className="mt-3 space-y-1.5">
                {(corridorData ?? []).map((c) => {
                  const pct = c.utilization * 100;
                  const color =
                    pct >= 90 ? "#B23A2E" : pct >= 60 ? "#E8A13C" : "#2E9E8B";
                  return (
                    <li key={c.corridor} className="flex items-center gap-2 text-xs">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: color }}
                      />
                      <span className="flex-1 truncate text-muted">
                        {c.corridor.replace("<->", " ↔ ")}
                      </span>
                      <span className="w-16 text-right tabular-nums font-semibold text-fg">
                        {Math.round(pct)}% full
                      </span>
                    </li>
                  );
                })}
                {!corridorData && (
                  <li className="text-xs text-faint">Loading route data…</li>
                )}
              </ul>

              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-faint">
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: "#2E9E8B" }} />
                  room to spare
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: "#E8A13C" }} />
                  getting full
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: "#B23A2E" }} />
                  overloaded
                </span>
              </div>
            </section>
          )}

          <ScenarioHistory
            entries={history}
            shownId={result ? shownRunId : null}
            onShow={showRun}
            onClear={() => {
              setHistory([]);
              setShownRunId(null);
            }}
          />

          {/* Map key — collapsed by default (layer toggles above already show
              swatches; expand for the province-shading legend) */}
          <section className="panel p-5">
            <details className="group/key">
              <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-semibold text-fg">
                Map key
                <ChevronRight className="h-4 w-4 text-faint transition-transform group-open/key:rotate-90" />
              </summary>
              <ul className="mt-3 space-y-2 text-sm text-muted">
                {LAYERS.filter((l) => layers[l.id]).map((l) => (
                  <li key={l.id} className="flex items-center gap-2.5">
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${l.estimated ? "opacity-40" : ""}`}
                      style={{ backgroundColor: l.swatch }}
                    />
                    <span className={l.estimated ? "text-faint" : ""}>{l.label}</span>
                  </li>
                ))}
                {LAYERS.every((l) => !layers[l.id]) && (
                  <li className="text-xs text-faint">Nothing shown on the map.</li>
                )}
              </ul>
              {layers.provinces && (
                <div className="mt-3 rounded-md border border-line bg-elevated px-3 py-2.5">
                  <p className="text-xs font-semibold text-fg">Province colours</p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <span
                      className="h-2.5 w-16 rounded-sm"
                      style={{
                        background:
                          "linear-gradient(to right, rgba(178,58,46,0.48), rgba(178,58,46,0.10))",
                      }}
                    />
                    <span className="text-[11px] text-muted">
                      short on power (darker = worse)
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <span
                      className="h-2.5 w-16 rounded-sm"
                      style={{
                        background:
                          "linear-gradient(to right, rgba(46,158,139,0.26), rgba(46,158,139,0.06))",
                      }}
                    />
                    <span className="text-[11px] text-muted">
                      spare power (darker = more)
                    </span>
                  </div>
                  <p className="mt-1 text-[10px] text-faint">
                    Colour depth caps at ±2,500 MW.
                  </p>
                </div>
              )}
              {layers.mv && (
                <p className="mt-3 rounded-md border border-warn/25 bg-warn/5 px-3 py-2 text-[11px] leading-relaxed text-faint">
                  Estimated local wiring — a rough guess from satellite + population data,
                  not real records. Shown for context only; it never feeds into any
                  calculation.
                </p>
              )}
            </details>
          </section>

        </aside>

        {/* ── Center: map + KPIs + results ────────────────────────────── */}
        <section className="flex flex-col gap-4">
          {/* Map */}
          <div className="panel relative h-[460px] overflow-hidden sm:h-[560px] lg:h-[660px] xl:h-[720px]">
            {view === "grid" ? (
              <GridMap
                layers={layers}
                onSelect={setSelected}
                corridors={corridorData}
                zones={zoneData}
              />
            ) : view === "demand" ? (
              <DemandMap />
            ) : (
              <ForecastView />
            )}

            {/* view switcher — Grid | Demand | Forecast */}
            <div className="absolute left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-full border border-line bg-panel/85 p-0.5 backdrop-blur-sm">
              {(["grid", "demand", "forecast"] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => {
                    setView(v);
                    if (v !== "grid") setSelected(null);
                  }}
                  aria-pressed={view === v}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold capitalize transition-colors ${
                    view === v
                      ? "bg-amber/15 text-amber"
                      : "text-muted hover:text-fg"
                  }`}
                >
                  {v === "grid" ? "Grid" : v === "demand" ? "Demand" : "Forecast"}
                </button>
              ))}
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-[6] rounded-xl"
              style={{ boxShadow: "inset 0 0 0 1px rgba(194,65,12,0.14), inset 0 0 70px -30px rgba(194,65,12,0.55)" }}
            />
            {view === "grid" && (
              <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-md bg-panel/80 px-2 py-1 text-[11px] tabular-nums text-muted backdrop-blur-sm">
                30.40° N · 69.30° E
              </div>
            )}

            {/* Floating asset inspector — on demand only: appears when an
                asset is clicked, ✕ or Esc closes it. Slim card over the map
                (the old permanent right column is gone; map keeps the space). */}
            {selected && (
              <div className="absolute right-3 top-3 z-20 max-h-[calc(100%-1.5rem)] w-[min(300px,calc(100%-1.5rem))] overflow-y-auto rounded-xl border border-line bg-panel/95 p-4 shadow-panel backdrop-blur-sm">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-faint">
                    Selected item
                  </span>
                  <button
                    onClick={() => setSelected(null)}
                    className="flex h-7 w-7 items-center justify-center rounded-md text-faint hover:bg-elevated hover:text-fg"
                    aria-label="Close details"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <InspectorBody selected={selected} />
              </div>
            )}
          </div>

          {/* KPI bar */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {KPIS.map((k) => (
              <div key={k.label} className="panel p-5">
                <div className="flex items-baseline gap-1">
                  <span className="text-xl font-semibold tabular-nums text-fg">{k.value}</span>
                  {k.unit && <span className="text-xs font-semibold text-amber">{k.unit}</span>}
                </div>
                <p className="mt-1 flex items-center gap-1 text-xs text-muted">
                  {k.label}
                  <InfoTip text={k.tip} />
                </p>
                <span className="pill mt-2">{k.note}</span>
              </div>
            ))}
          </div>

          {/* Temperature slider — kept as a prototype but demoted until the
              DISCO demand layer lands: collapsed by default, lazy-mounted on
              first open so the closed state costs nothing. */}
          <section className="panel">
            <button
              type="button"
              onClick={() => setShowSlider((v) => !v)}
              aria-expanded={showSlider}
              className="flex w-full items-center justify-between gap-3 rounded-xl p-4 text-left transition-colors hover:bg-elevated/60"
            >
              <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
                <Thermometer className="h-4 w-4 text-amber" strokeWidth={1.75} />
                Temperature vs evening demand
                <span className="pill">prototype · awaiting DISCO demand layer</span>
              </span>
              <ChevronRight
                className={`h-4 w-4 shrink-0 text-faint transition-transform ${
                  showSlider ? "rotate-90" : ""
                }`}
              />
            </button>
            {showSlider && (
              <div className="border-t border-line">
                <TempSlider peakAvailMw={peakAvailMw} frameless />
              </div>
            )}
          </section>

          {/* Scenario results — appears below KPI bar after a run */}
          {(result || scenarioError) && (
            <div className="panel p-5">
              <ScenarioResults
                result={result}
                error={scenarioError}
                onClear={clearResults}
              />
            </div>
          )}
        </section>

      </div>
    </div>

      <PageCaveat prominent>
        This is a model of the grid, not the grid itself. The province
        supply-and-demand figures use estimated demand and a simplified way of
        moving power between regions, and the &quot;estimated local wiring&quot;
        layer is only for context — it never affects the numbers. Substations and
        main lines come from official grid data; the lighter background lines are
        from open maps and can be patchy in places.
      </PageCaveat>
    </>
  );
}

/** Inspector content for a selected map asset — all fields + the
    "Data & sources" expander, unchanged; now hosted in the on-demand
    floating card instead of a permanent column. */
function InspectorBody({ selected }: { selected: NonNullable<Selection> }) {
  return (
    <>
            {selected.kind === "plant" && (
              <div className="mt-4">
                <p className="font-display text-lg font-semibold leading-tight text-fg">
                  {selected.name}
                </p>
                <span className="pill mt-2 capitalize">{selected.fuel}</span>
                <dl className="mt-4 space-y-2 text-sm">
                  <Row k="Type" v="Power plant" />
                  <Row k="Runs on" v={selected.fuel} className="capitalize" />
                  <Row
                    k="Max output"
                    v={selected.capacity_mw == null ? "unknown" : `${selected.capacity_mw.toLocaleString()} MW`}
                    num
                  />
                  <Row k="Location" v={`${selected.lat.toFixed(3)}, ${selected.lon.toFixed(3)}`} num />
                </dl>
              </div>
            )}

            {selected.kind === "line" && (
              <div className="mt-4">
                <p className="font-display text-lg font-semibold leading-tight text-fg">
                  {selected.name || "Power line"}
                </p>
                {selected.status && selected.status !== "existing" && (
                  <span className="pill mt-2 capitalize">{selected.status}</span>
                )}
                {selected.elecStatus?.startsWith("geographic only") && (
                  <span className="pill mt-2">map line only — not linked to the grid model</span>
                )}
                <dl className="mt-4 space-y-2 text-sm">
                  <Row k="Type" v="Power line" />
                  <Row
                    k="Voltage"
                    v={selected.voltage === "unknown" ? "not labelled" : selected.voltage}
                  />
                  {selected.rateTotalMva != null && (
                    <Row
                      k="Carrying capacity"
                      v={`${selected.rateTotalMva.toLocaleString()} MVA${
                        selected.circuits
                          ? ` (${selected.circuitsInService ?? selected.circuits}/${selected.circuits} circuits in use)`
                          : ""
                      }`}
                      num
                    />
                  )}
                </dl>
                <Sources>
                  {selected.fromName && selected.toName && (
                    <Row k="Model link" v={`${selected.fromName} — ${selected.toName}`} />
                  )}
                  {selected.ratePerCkt && (
                    <Row k="Per circuit" v={`${selected.ratePerCkt} MVA`} num />
                  )}
                  <Row k="Map source" v={selected.source} />
                  {selected.rateSource && <Row k="Capacity source" v={selected.rateSource} />}
                  {!selected.rateSource && selected.matchNote && (
                    <Row k="Why no capacity" v={selected.matchNote} />
                  )}
                </Sources>
              </div>
            )}

            {selected.kind === "province" && (
              <div className="mt-4">
                <p className="font-display text-lg font-semibold leading-tight text-fg">
                  {selected.zone}
                </p>
                <span
                  className="pill mt-2"
                  style={
                    (selected.deliveredMw ?? 0) < -1
                      ? { color: "#B23A2E", borderColor: "#B23A2E44" }
                      : { color: "#2E9E8B", borderColor: "#2E9E8B44" }
                  }
                >
                  {(selected.deliveredMw ?? 0) < -1
                    ? "short on power"
                    : "has enough power"}
                </span>
                <dl className="mt-4 space-y-2 text-sm">
                  {selected.availMw != null && (
                    <Row
                      k="Power available"
                      v={`${Math.round(selected.availMw).toLocaleString()} MW`}
                      num
                    />
                  )}
                  {selected.demandMw != null && (
                    <Row
                      k="Demand"
                      v={`${Math.round(selected.demandMw).toLocaleString()} MW`}
                      num
                    />
                  )}
                  {selected.balanceMw != null && (
                    <Row
                      k="Local surplus / shortfall"
                      v={`${Math.round(selected.balanceMw).toLocaleString()} MW`}
                      num
                    />
                  )}
                  {selected.transferMw != null && (
                    <Row
                      k="Imported / exported"
                      v={`${selected.transferMw >= 0 ? "+" : ""}${Math.round(
                        selected.transferMw
                      ).toLocaleString()} MW ${
                        selected.transferMw >= 0 ? "imported" : "exported"
                      }`}
                      num
                    />
                  )}
                  {selected.deliveredMw != null && (
                    <Row
                      k="Final balance"
                      v={`${Math.round(selected.deliveredMw).toLocaleString()} MW`}
                      num
                    />
                  )}
                </dl>
                <Sources>
                  <Row
                    k="Power data"
                    v="OpenGridPK/OSM plant inventory × assumption-labeled availability factors"
                  />
                  <Row
                    k="Demand data"
                    v="National total measured (NEPRA/NPCC); provincial split estimated (PTGM 2015 population proxy)"
                  />
                  <Row
                    k="Transfer model"
                    v="Simplified proportional zonal pool — not power-flow. ICT folded into Punjab."
                  />
                  <Row k="Boundaries" v="Natural Earth (cartographic context only)" />
                </Sources>
              </div>
            )}

            {selected.kind === "corridor" && (
              <div className="mt-4">
                <p className="font-display text-lg font-semibold leading-tight text-fg">
                  {selected.corridor.replace("<->", " ↔ ")}
                </p>
                <span className="pill mt-2">
                  {selected.hvdc ? "Direct-current link (HVDC)" : "Transmission route"}
                </span>
                <dl className="mt-4 space-y-2 text-sm">
                  <Row k="Route" v={selected.lineName} />
                  {selected.requiredMw != null && (
                    <Row
                      k="Power that needs to move"
                      v={`${Math.round(selected.requiredMw).toLocaleString()} MW`}
                      num
                    />
                  )}
                  {selected.capacityMva != null && (
                    <Row
                      k="Line capacity"
                      v={`${Math.round(selected.capacityMva).toLocaleString()} ${
                        selected.hvdc ? "MW" : "MVA"
                      }`}
                      num
                    />
                  )}
                  {selected.utilization != null && (
                    <Row
                      k="How full"
                      v={`${(selected.utilization * 100).toFixed(0)}%`}
                      num
                    />
                  )}
                </dl>

                {/* N-1: what happens if this corridor is lost. Zonal
                    energy-balance adequacy — not stability / power flow. */}
                {selected.n1Status && (
                  <div className="mt-4 rounded-md border border-line bg-panel/60 px-3 py-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
                      If this route is lost (N-1)
                    </p>
                    <span
                      className="pill mt-1.5"
                      style={
                        selected.n1Status === "critical"
                          ? { background: "rgba(178,58,46,0.12)", color: "#B23A2E" }
                          : { background: "rgba(46,158,139,0.12)", color: "#22766A" }
                      }
                    >
                      {selected.n1Status === "critical"
                        ? "CRITICAL — demand strands"
                        : "Absorbed — rest of grid covers it"}
                    </span>
                    <dl className="mt-2 space-y-1.5 text-sm">
                      {selected.n1BaseFlowMw != null && (
                        <Row
                          k="Flow before loss"
                          v={`${Math.round(selected.n1BaseFlowMw).toLocaleString()} MW`}
                          num
                        />
                      )}
                      {selected.n1Status === "critical" &&
                        selected.n1StrandedTotalMw != null && (
                          <Row
                            k="Demand stranded"
                            v={`${Math.round(selected.n1StrandedTotalMw).toLocaleString()} MW${
                              selected.n1StrandedByZone
                                ? " (" +
                                  Object.entries(selected.n1StrandedByZone)
                                    .map(
                                      ([z, v]) =>
                                        `${z} ${Math.round(v).toLocaleString()}`
                                    )
                                    .join(", ") +
                                  ")"
                                : ""
                            }`}
                            num
                          />
                        )}
                      <Row
                        k="Method"
                        v="Zonal energy-balance adequacy under single-corridor loss — max-flow deliverability on the reduced corridor graph, pool-rule rationing. Not stability or power-flow analysis."
                      />
                    </dl>
                  </div>
                )}
                <Sources>
                  <Row k="Map source" v={selected.geometrySource} />
                  <Row k="Capacity source" v="Rated capacity from PSS/E (measured)" />
                  <Row
                    k="Method"
                    v="Zonal estimate — required inter-provincial transfer routed capacity-proportionally. Not power-flow-solved line flow."
                  />
                </Sources>
              </div>
            )}

            {selected.kind === "substation" && (
              <div className="mt-4">
                <p className="font-display text-lg font-semibold leading-tight text-fg">
                  {selected.name}
                </p>
                <span className="pill mt-2 capitalize">{selected.status}</span>
                {selected.elecStatus?.startsWith("geographic only") && (
                  <span className="pill mt-2">map location only — not linked to the grid model</span>
                )}
                {selected.matchConfidence && selected.psseBus != null && (
                  <span className="pill mt-2">
                    linked to grid model · {selected.matchConfidence} confidence
                  </span>
                )}
                <dl className="mt-4 space-y-2 text-sm">
                  <Row k="Type" v="Substation" />
                  <Row
                    k="Voltage"
                    v={selected.voltage_kv == null ? "not labelled" : `${selected.voltage_kv} kV`}
                  />
                  {selected.transformerMva != null && (
                    <Row
                      k="Transformer capacity"
                      v={`${selected.transformerMva.toLocaleString()} MVA in use${
                        selected.transformerMvaInstalled &&
                        selected.transformerMvaInstalled !== selected.transformerMva
                          ? ` (${selected.transformerMvaInstalled.toLocaleString()} installed)`
                          : ""
                      }`}
                      num
                    />
                  )}
                  {selected.genMwInstalled != null && (
                    <Row
                      k="On-site generation"
                      v={`${(selected.genMw ?? 0).toLocaleString()} MW in use${
                        selected.genMwInstalled !== selected.genMw
                          ? ` (${selected.genMwInstalled.toLocaleString()} installed)`
                          : ""
                      }`}
                      num
                    />
                  )}
                  <Row k="Location" v={`${selected.lat.toFixed(3)}, ${selected.lon.toFixed(3)}`} num />
                </dl>
                <Sources>
                  {selected.psseBus != null && (
                    <Row
                      k="Model bus"
                      v={`${selected.psseBus} ${selected.psseBusName ?? ""} (${selected.psseKv ?? "?"} kV)`}
                    />
                  )}
                  <Row k="Map source" v="NTDC GIS (permissioned)" />
                  {selected.psseBus != null && (
                    <Row k="Electrical source" v="PSS/E SP-2025-Normal (NTDC, measured)" />
                  )}
                </Sources>
              </div>
            )}
    </>
  );
}

function Row({
  k, v, num, className = "",
}: {
  k: string; v: string; num?: boolean; className?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line/60 pb-2">
      <dt className="shrink-0 text-faint">{k}</dt>
      <dd className={`text-right text-fg ${num ? "tabular-nums" : ""} ${className}`}>{v}</dd>
    </div>
  );
}

/** Collapsible "Data & sources" — keeps the technical provenance available but
    out of the way for a first-time reader. */
function Sources({ children }: { children: ReactNode }) {
  return (
    <details className="group/src mt-3">
      <summary className="flex cursor-pointer list-none items-center gap-1 text-[11px] font-medium text-muted transition-colors hover:text-fg">
        <ChevronRight className="h-3 w-3 transition-transform group-open/src:rotate-90" />
        Data &amp; sources
      </summary>
      <dl className="mt-2 space-y-2 text-xs">{children}</dl>
    </details>
  );
}
