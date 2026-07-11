"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import {
  Sun,
  Wind,
  BatteryCharging,
  Cable,
  PowerOff,
  TrendingUp,
  Layers,
  Info,
  Lock,
  MousePointerClick,
  X,
  Loader2,
  Terminal,
} from "lucide-react";
import type { Selection } from "./grid-map";
import { ScenarioForm, type ToolId } from "./scenario-form";
import { ScenarioResults } from "./scenario-results";
import { ScenarioHistory, type HistoryEntry } from "./scenario-history";
import { PageCaveat } from "@/components/page-caveat";
import {
  postScenario,
  type CorridorRow,
  type CorridorStressStatic,
  type ScenarioRequest,
  type ScenarioResponse,
  type ZoneBalance,
} from "@/lib/api";

/* Map renders client-side only (MapLibre needs the browser) */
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

const LAYERS = [
  { id: "plants",      label: "Power plants",                       swatch: "#E8A13C", count: 231,   estimated: false },
  { id: "provinces",   label: "Province balance — delivered (model)", swatch: "#B23A2E", count: 5,  estimated: true },
  { id: "corridor",    label: "Corridor stress — transfer vs capacity", swatch: "#2E9E8B", count: 7, estimated: false },
  { id: "ntdc500",     label: "500 kV — NTDC GIS",                  swatch: "#B23A2E", count: 73,    estimated: false },
  { id: "ntdc220",     label: "220 kV — NTDC GIS",                  swatch: "#C47E25", count: 115,   estimated: false },
  { id: "ntdcPlanned", label: "Planned / ongoing — NTDC (incl. 765 kV)", swatch: "#8A4FA8", count: 70, estimated: false },
  { id: "subs",        label: "Grid stations — NTDC (named)",       swatch: "#46586A", count: 128,   estimated: false },
  { id: "132",         label: "132 kV lines — OSM",                 swatch: "#5E7C8E", count: 1388,  estimated: false },
  { id: "66",          label: "66 kV lines — OSM",                  swatch: "#6F8F6A", count: 123,   estimated: false },
  { id: "osmhv",       label: "500/220 kV — OSM (legacy)",          swatch: "#B6AE9C", count: 522,   estimated: false },
  { id: "unknown",     label: "Other / unlabelled — OSM",           swatch: "#B6AE9C", count: 1891,  estimated: false },
  { id: "mv",          label: "Est. distribution (gridfinder, modeled)", swatch: "#A082D2", count: 78086, estimated: true },
];

// Tools wired to the engine. battery/line stay disabled — engine has no battery
// fuel type and cannot model line additions (no AC power-flow).
const SCENARIO_TOOLS = [
  { id: "solar",   label: "Add solar farm",       icon: Sun,            live: true  },
  { id: "wind",    label: "Add wind corridor",    icon: Wind,           live: true  },
  { id: "battery", label: "Add battery storage",  icon: BatteryCharging, live: false },
  { id: "line",    label: "Add transmission line", icon: Cable,         live: false },
  { id: "retire",  label: "Retire a plant",        icon: PowerOff,      live: true  },
  { id: "demand",  label: "Raise demand",          icon: TrendingUp,    live: true  },
] as const;

const KPIS = [
  { value: "48,316", unit: "MW", label: "Installed capacity", note: "measured"  },
  { value: "99.5",   unit: "%",  label: "Backbone coverage",  note: "measured — NTDC GIS" },
  { value: "3,887",  unit: "",   label: "Network nodes",      note: "measured"  },
  { value: "2.13",   unit: "%",  label: "Forecast MAPE",      note: "test set"  },
];

/* ── component ───────────────────────────────────────────────────────────── */

export function ExploreConsole() {
  const [selected, setSelected] = useState<Selection>(null);
  const [layers, setLayers]   = useState<Record<string, boolean>>({
    plants: true, provinces: true, corridor: true, ntdc500: true,
    ntdc220: true, ntdcPlanned: false, subs: true,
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

  return (
    <>
    <div className="container-wide py-6">
      {/* ── Console header ──────────────────────────────────────────────── */}
      <div className="relative isolate mb-4 overflow-hidden rounded-2xl border border-white/10 bg-ink px-5 py-4 sm:px-6">
        <div aria-hidden="true" className="bg-contour-light pointer-events-none absolute inset-0 opacity-[0.05]" />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{ background: "radial-gradient(60% 140% at 0% 0%, rgba(249,115,22,0.16), transparent 60%)" }}
        />
        <div className="relative flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="font-sans text-xs font-semibold uppercase tracking-[0.2em] text-amber-light">
              Console
            </span>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-white">
              Grid explorer
            </h1>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 font-sans text-[10px] font-semibold uppercase tracking-wider text-white/75">
            <span className="h-1.5 w-1.5 rounded-full bg-ok" />
            Live data · NTDC GIS · OSM 2026 · OpenGridPK
          </span>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[260px_1fr_300px]">
        {/* ── Left: layers + scenario toolkit ─────────────────────────── */}
        <aside className="flex flex-col gap-4">
          {/* Layers */}
          <section className="panel p-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-fg">
                <Layers className="h-4 w-4 text-amber" strokeWidth={1.75} />
                Layers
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
            <ul className="mt-3 space-y-1">
              {LAYERS.map((l) => (
                <li key={l.id}>
                  <label className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm text-muted transition-colors hover:bg-elevated">
                    <input
                      type="checkbox"
                      checked={!!layers[l.id]}
                      onChange={() => toggle(l.id)}
                      className="peer sr-only"
                    />
                    <span
                      className="flex h-4 w-4 items-center justify-center rounded border border-line peer-checked:border-amber"
                      aria-hidden="true"
                    >
                      <span
                        className="h-2 w-2 rounded-[2px]"
                        style={{ backgroundColor: layers[l.id] ? l.swatch : "transparent" }}
                      />
                    </span>
                    <span className="flex-1 peer-checked:text-fg">{l.label}</span>
                    <span className="text-[11px] tabular-nums text-faint">
                      {l.count.toLocaleString()}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </section>

          {/* Corridor stress panel */}
          {layers.corridor && (
            <section className="panel p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-fg">Corridor stress</h2>
                {liveCorridors ? (
                  <span className="pill bg-ok/10 text-ok border-ok/20">Live scenario</span>
                ) : (
                  <span className="pill">Baseline</span>
                )}
              </div>

              {liveCorridors && result ? (
                <div className="mt-2">
                  <p className="text-[11px] leading-snug text-muted">{result.action_desc}</p>
                  <button
                    onClick={() => setCorridorUseLive(false)}
                    className="mt-1 text-[11px] text-amber underline-offset-2 hover:underline"
                  >
                    Show baseline instead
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
                    <li key={c.corridor} className="flex items-center gap-2 text-[11px]">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: color }}
                      />
                      <span className="flex-1 truncate text-muted">
                        {c.corridor.replace("<->", " ↔ ")}
                      </span>
                      <span className="tabular-nums text-faint">
                        {Math.round(c.required_mw).toLocaleString()}/
                        {Math.round(c.capacity).toLocaleString()}
                      </span>
                      <span className="w-11 text-right tabular-nums font-semibold text-fg">
                        {pct.toFixed(1)}%
                      </span>
                    </li>
                  );
                })}
                {!corridorData && (
                  <li className="text-[11px] text-faint">Loading corridor data…</li>
                )}
              </ul>

              <div className="mt-3 flex items-center gap-3 text-[10px] text-faint">
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: "#2E9E8B" }} />
                  headroom
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: "#E8A13C" }} />
                  tight (≥60%)
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: "#B23A2E" }} />
                  at/over (≥90%)
                </span>
              </div>

              <p className="mt-2 text-[10px] leading-relaxed text-faint">
                {corridorStatic?.label ??
                  "Corridor utilisation = required inter-provincial transfer (zonal balance model) vs rated cut-set capacity (measured, PSS/E). Zonal estimate, not power-flow-solved line flows."}
              </p>
            </section>
          )}

          {/* Scenario toolkit */}
          <section className="panel p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-fg">Scenario toolkit</h2>
              <div className="flex items-center gap-2">
                {(result || scenarioError || activeTool) && (
                  <button
                    onClick={resetToBaseline}
                    className="rounded-md border border-line px-2 py-0.5 text-[11px] font-semibold text-muted transition-colors hover:bg-elevated hover:text-fg"
                    title="Back to baseline — clears the scenario and recolors the map"
                  >
                    Reset
                  </button>
                )}
                <span className="pill bg-ok/10 text-ok border-ok/20">Live</span>
              </div>
            </div>

            {/* Backend requirement notice */}
            <div className="mt-2 flex items-start gap-2 rounded-lg border border-line bg-elevated px-2.5 py-2">
              <Terminal className="mt-0.5 h-3 w-3 shrink-0 text-faint" strokeWidth={1.75} />
              <p className="text-[10px] leading-relaxed text-faint">
                Requires the Python backend:{" "}
                <code className="rounded bg-line/60 px-1 text-[9px]">
                  uvicorn api.main:app --port 8000
                </code>
              </p>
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
                            ? "Battery not in engine fuel types"
                            : "Requires AC power-flow model (coming later)"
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
        </aside>

        {/* ── Center: map + KPIs + results ────────────────────────────── */}
        <section className="flex flex-col gap-4">
          {/* Map */}
          <div className="panel relative h-[440px] overflow-hidden sm:h-[520px] lg:h-[600px]">
            <GridMap
              layers={layers}
              onSelect={setSelected}
              corridors={corridorData}
              zones={zoneData}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-[6] rounded-xl"
              style={{ boxShadow: "inset 0 0 0 1px rgba(194,65,12,0.14), inset 0 0 70px -30px rgba(194,65,12,0.55)" }}
            />
            <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-md bg-panel/80 px-2 py-1 text-[11px] tabular-nums text-muted backdrop-blur-sm">
              30.40° N · 69.30° E
            </div>
          </div>

          {/* KPI bar */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {KPIS.map((k) => (
              <div key={k.label} className="panel p-4">
                <div className="flex items-baseline gap-1">
                  <span className="text-xl font-semibold tabular-nums text-fg">{k.value}</span>
                  {k.unit && <span className="text-xs font-semibold text-amber">{k.unit}</span>}
                </div>
                <p className="mt-1 text-xs text-muted">{k.label}</p>
                <span className="pill mt-2">{k.note}</span>
              </div>
            ))}
          </div>

          {/* Scenario results — appears below KPI bar after a run */}
          {(result || scenarioError) && (
            <div className="panel p-4">
              <ScenarioResults
                result={result}
                error={scenarioError}
                onClear={clearResults}
              />
            </div>
          )}
        </section>

        {/* ── Right: inspector + legend ────────────────────────────────── */}
        <aside className="flex flex-col gap-4">
          <section className="panel flex-1 p-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-fg">
                <Info className="h-4 w-4 text-amber" strokeWidth={1.75} />
                Asset inspector
              </h2>
              {selected && (
                <button
                  onClick={() => setSelected(null)}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-faint hover:bg-elevated hover:text-fg"
                  aria-label="Clear selection"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {selected === null && (
              <div className="mt-6 flex flex-col items-center rounded-lg border border-dashed border-line px-4 py-10 text-center">
                <MousePointerClick className="h-6 w-6 text-faint" strokeWidth={1.5} />
                <p className="mt-3 text-sm text-muted">No asset selected</p>
                <p className="mt-1 text-xs leading-relaxed text-faint">
                  Click a glowing plant, a grid station, or a transmission line on the map to see its details here.
                </p>
              </div>
            )}

            {selected?.kind === "plant" && (
              <div className="mt-4">
                <p className="font-display text-lg font-semibold leading-tight text-fg">
                  {selected.name}
                </p>
                <span className="pill mt-2 capitalize">{selected.fuel}</span>
                <dl className="mt-4 space-y-2 text-sm">
                  <Row k="Type" v="Power plant" />
                  <Row k="Fuel" v={selected.fuel} className="capitalize" />
                  <Row
                    k="Capacity"
                    v={selected.capacity_mw == null ? "unknown" : `${selected.capacity_mw.toLocaleString()} MW`}
                    num
                  />
                  <Row k="Coordinates" v={`${selected.lat.toFixed(3)}, ${selected.lon.toFixed(3)}`} num />
                </dl>
              </div>
            )}

            {selected?.kind === "line" && (
              <div className="mt-4">
                <p className="font-display text-lg font-semibold leading-tight text-fg">
                  {selected.name || "Transmission line"}
                </p>
                {selected.status && selected.status !== "existing" && (
                  <span className="pill mt-2 capitalize">{selected.status}</span>
                )}
                {selected.elecStatus?.startsWith("geographic only") && (
                  <span className="pill mt-2">geometry only — no electrical match</span>
                )}
                <dl className="mt-4 space-y-2 text-sm">
                  <Row k="Type" v="Transmission line" />
                  <Row k="Voltage" v={selected.voltage === "unknown" ? "unlabelled" : selected.voltage} />
                  {selected.fromName && selected.toName && (
                    <Row k="PSS/E branch" v={`${selected.fromName} — ${selected.toName}`} />
                  )}
                  {selected.rateTotalMva != null && (
                    <Row
                      k="Thermal rating"
                      v={`${selected.rateTotalMva.toLocaleString()} MVA${
                        selected.circuits
                          ? ` (${selected.circuitsInService ?? selected.circuits}/${selected.circuits} ckt in service)`
                          : ""
                      }`}
                      num
                    />
                  )}
                  {selected.ratePerCkt && (
                    <Row k="Per circuit" v={`${selected.ratePerCkt} MVA`} num />
                  )}
                  <Row k="Geometry source" v={selected.source} />
                  {selected.rateSource && <Row k="Rating source" v={selected.rateSource} />}
                  {!selected.rateSource && selected.matchNote && (
                    <Row k="Why no rating" v={selected.matchNote} />
                  )}
                </dl>
              </div>
            )}

            {selected?.kind === "province" && (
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
                    ? "deficit after transfers"
                    : "no unserved deficit"}
                </span>
                <dl className="mt-4 space-y-2 text-sm">
                  {selected.availMw != null && (
                    <Row
                      k="Available gen"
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
                      k="Local balance"
                      v={`${Math.round(selected.balanceMw).toLocaleString()} MW`}
                      num
                    />
                  )}
                  {selected.transferMw != null && (
                    <Row
                      k="Transfer"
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
                      k="Delivered balance"
                      v={`${Math.round(selected.deliveredMw).toLocaleString()} MW`}
                      num
                    />
                  )}
                  <Row
                    k="Gen source"
                    v="OpenGridPK/OSM plant inventory × assumption-labeled availability factors"
                  />
                  <Row
                    k="Demand source"
                    v="National total measured (NEPRA/NPCC); provincial split estimated (PTGM 2015 population proxy)"
                  />
                  <Row
                    k="Transfer model"
                    v="Simplified proportional zonal pool — not power-flow. ICT folded into Punjab."
                  />
                  <Row k="Boundaries" v="Natural Earth (cartographic context only)" />
                </dl>
              </div>
            )}

            {selected?.kind === "corridor" && (
              <div className="mt-4">
                <p className="font-display text-lg font-semibold leading-tight text-fg">
                  {selected.corridor.replace("<->", " ↔ ")}
                </p>
                <span className="pill mt-2">
                  {selected.hvdc ? "HVDC corridor" : "AC corridor (cut-set)"}
                </span>
                <dl className="mt-4 space-y-2 text-sm">
                  <Row k="Route" v={selected.lineName} />
                  {selected.requiredMw != null && (
                    <Row
                      k="Required transfer"
                      v={`${Math.round(selected.requiredMw).toLocaleString()} MW (balance model)`}
                      num
                    />
                  )}
                  {selected.capacityMva != null && (
                    <Row
                      k="Rated capacity"
                      v={`${Math.round(selected.capacityMva).toLocaleString()} ${
                        selected.hvdc ? "MW" : "MVA"
                      } (PSS/E, measured)`}
                      num
                    />
                  )}
                  {selected.utilization != null && (
                    <Row
                      k="Utilisation"
                      v={`${(selected.utilization * 100).toFixed(1)}%`}
                      num
                    />
                  )}
                  <Row k="Geometry" v={selected.geometrySource} />
                  <Row
                    k="Method"
                    v="Zonal estimate — required inter-provincial transfer routed capacity-proportionally. Not power-flow-solved line flow."
                  />
                </dl>
              </div>
            )}

            {selected?.kind === "substation" && (
              <div className="mt-4">
                <p className="font-display text-lg font-semibold leading-tight text-fg">
                  {selected.name}
                </p>
                <span className="pill mt-2 capitalize">{selected.status}</span>
                {selected.elecStatus?.startsWith("geographic only") && (
                  <span className="pill mt-2">geographic only — no electrical match</span>
                )}
                {selected.matchConfidence && selected.psseBus != null && (
                  <span className="pill mt-2">
                    PSS/E match · {selected.matchConfidence} confidence
                  </span>
                )}
                <dl className="mt-4 space-y-2 text-sm">
                  <Row k="Type" v="Grid station" />
                  <Row
                    k="Voltage"
                    v={selected.voltage_kv == null ? "unlabelled" : `${selected.voltage_kv} kV`}
                  />
                  {selected.psseBus != null && (
                    <Row
                      k="PSS/E bus"
                      v={`${selected.psseBus} ${selected.psseBusName ?? ""} (${selected.psseKv ?? "?"} kV)`}
                    />
                  )}
                  {selected.transformerMva != null && (
                    <Row
                      k="Transformation"
                      v={`${selected.transformerMva.toLocaleString()} MVA in service${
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
                      k="Generation"
                      v={`${(selected.genMw ?? 0).toLocaleString()} MW in service${
                        selected.genMwInstalled !== selected.genMw
                          ? ` (${selected.genMwInstalled.toLocaleString()} installed)`
                          : ""
                      }`}
                      num
                    />
                  )}
                  <Row k="Coordinates" v={`${selected.lat.toFixed(3)}, ${selected.lon.toFixed(3)}`} num />
                  <Row k="Geometry source" v="NTDC GIS (permissioned)" />
                  {selected.psseBus != null && (
                    <Row k="Electrical source" v="PSS/E SP-2025-Normal (NTDC, measured)" />
                  )}
                </dl>
              </div>
            )}
          </section>

          <ScenarioHistory
            entries={history}
            shownId={result ? shownRunId : null}
            onShow={showRun}
            onClear={() => {
              setHistory([]);
              setShownRunId(null);
            }}
          />

          <section className="panel p-4">
            <h2 className="text-sm font-semibold text-fg">Legend</h2>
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
                <li className="text-xs text-faint">All layers hidden.</li>
              )}
            </ul>
            {layers.provinces && (
              <div className="mt-3 rounded-md border border-line bg-elevated px-3 py-2">
                <p className="text-[11px] font-semibold text-fg">Province shading</p>
                <div className="mt-1.5 flex items-center gap-2">
                  <span
                    className="h-2.5 w-16 rounded-sm"
                    style={{
                      background:
                        "linear-gradient(to right, rgba(178,58,46,0.48), rgba(178,58,46,0.10))",
                    }}
                  />
                  <span className="text-[11px] text-muted">
                    deficit after transfers (deeper = larger)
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
                    surplus (deeper = larger pre-transfer surplus)
                  </span>
                </div>
                <p className="mt-1 text-[10px] text-faint">
                  Scale saturates at ±2,500 MW. Engine values (zonal model).
                </p>
              </div>
            )}
            {layers.mv && (
              <p className="mt-3 rounded-md border border-warn/25 bg-warn/5 px-3 py-2 text-[11px] leading-relaxed text-faint">
                Modeled/predicted medium-voltage lines from satellite + population data
                (gridfinder, ~75% global accuracy; the source flags Pakistan as a weak case).
                Not measured infrastructure. Shown for spatial density only; excluded from all
                balance/scenario calculations.
              </p>
            )}
          </section>
        </aside>
      </div>
    </div>

      <PageCaveat prominent>
        This is a model of the grid, not the grid itself. Province balances use
        scaled demand and a simplified transfer assumption, and the estimated
        distribution layer is here for visual context only. It never feeds the
        numbers. Grid stations and routes come from the permissioned NTDC GIS
        layer with PSS/E-measured ratings where matched; the OpenStreetMap
        layers beneath are patchy in a few regions.
      </PageCaveat>
    </>
  );
}

function Row({
  k, v, num, className = "",
}: {
  k: string; v: string; num?: boolean; className?: string;
}) {
  return (
    <div className="flex items-center justify-between border-b border-line/60 pb-2">
      <dt className="text-faint">{k}</dt>
      <dd className={`text-fg ${num ? "tabular-nums" : ""} ${className}`}>{v}</dd>
    </div>
  );
}
