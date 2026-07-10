"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import {
  Map as MapIcon,
  Share2,
  Zap,
  Flame,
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
import {
  postScenario,
  type ScenarioRequest,
  type ScenarioResponse,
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

const VIEWS = [
  { id: "geographic", label: "Geographic", icon: MapIcon, live: true },
  { id: "network",    label: "Network",    icon: Share2,  live: false },
  { id: "flow",       label: "Energy flow", icon: Zap,   live: false },
  { id: "heatmap",    label: "Demand heatmap", icon: Flame, live: false },
] as const;
type ViewId = (typeof VIEWS)[number]["id"];

const LAYERS = [
  { id: "plants",      label: "Power plants",                       swatch: "#E8A13C", count: 231,   estimated: false },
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
  { value: "78.7",   unit: "%",  label: "Backbone coverage",  note: "measured"  },
  { value: "3,887",  unit: "",   label: "Network nodes",      note: "measured"  },
  { value: "2.13",   unit: "%",  label: "Forecast MAPE",      note: "test set"  },
];

/* ── component ───────────────────────────────────────────────────────────── */

export function ExploreConsole() {
  const [view, setView]       = useState<ViewId>("geographic");
  const [selected, setSelected] = useState<Selection>(null);
  const [layers, setLayers]   = useState<Record<string, boolean>>({
    plants: true, ntdc500: true, ntdc220: true, ntdcPlanned: false, subs: true,
    "132": true, "66": false, osmhv: false, unknown: false, mv: false,
  });

  // Scenario state
  const [activeTool, setActiveTool]   = useState<ToolId | null>(null);
  const [loading, setLoading]         = useState(false);
  const [result, setResult]           = useState<ScenarioResponse | null>(null);
  const [scenarioError, setScenarioError] = useState<string | null>(null);

  const toggle = (id: string) =>
    setLayers((prev) => ({ ...prev, [id]: !prev[id] }));

  const activeView = VIEWS.find((v) => v.id === view)!;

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
    } catch (err) {
      setScenarioError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  function clearResults() {
    setResult(null);
    setScenarioError(null);
  }

  return (
    <div className="container-wide py-6">
      {/* ── Console header ──────────────────────────────────────────────── */}
      <div className="relative isolate mb-4 overflow-hidden rounded-2xl border border-white/10 bg-ink px-5 py-4 sm:px-6">
        <div aria-hidden="true" className="bg-contour-light pointer-events-none absolute inset-0 opacity-[0.05]" />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{ background: "radial-gradient(60% 140% at 0% 0%, rgba(232,161,60,0.16), transparent 60%)" }}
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
            <h2 className="flex items-center gap-2 text-sm font-semibold text-fg">
              <Layers className="h-4 w-4 text-amber" strokeWidth={1.75} />
              Layers
            </h2>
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

          {/* Scenario toolkit */}
          <section className="panel p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-fg">Scenario toolkit</h2>
              <span className="pill bg-ok/10 text-ok border-ok/20">Live</span>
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

        {/* ── Center: map + tabs + KPIs + results ─────────────────────── */}
        <section className="flex flex-col gap-4">
          {/* View tabs */}
          <div
            role="tablist"
            aria-label="Map view"
            className="flex gap-1 rounded-xl border border-line bg-panel p-1"
          >
            {VIEWS.map((v) => {
              const active = view === v.id;
              return (
                <button
                  key={v.id}
                  role="tab"
                  aria-selected={active}
                  onClick={() => setView(v.id)}
                  className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors duration-200 sm:text-sm ${
                    active
                      ? "bg-amber text-ink"
                      : "text-muted hover:bg-elevated hover:text-fg"
                  }`}
                >
                  <v.icon className="h-4 w-4" strokeWidth={1.75} />
                  <span className="hidden sm:inline">{v.label}</span>
                  {!v.live && (
                    <span className="hidden text-[9px] uppercase tracking-wider opacity-70 lg:inline">
                      soon
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Map */}
          <div className="panel relative h-[440px] overflow-hidden sm:h-[520px] lg:h-[600px]">
            <GridMap layers={layers} onSelect={setSelected} />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-[6] rounded-xl"
              style={{ boxShadow: "inset 0 0 0 1px rgba(196,126,37,0.14), inset 0 0 70px -30px rgba(196,126,37,0.55)" }}
            />
            <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-md bg-panel/80 px-2 py-1 text-[11px] tabular-nums text-muted backdrop-blur-sm">
              30.40° N · 69.30° E
            </div>
            {!activeView.live && (
              <div className="absolute inset-0 z-20 grid place-items-center bg-base/70 backdrop-blur-sm">
                <div className="max-w-xs px-6 text-center">
                  <activeView.icon className="mx-auto h-7 w-7 text-amber" strokeWidth={1.5} />
                  <p className="mt-3 font-display text-lg font-semibold text-fg">
                    {activeView.label} view
                  </p>
                  <p className="mt-1 text-sm text-muted">
                    Planned. The geographic map is live now — switch back any time.
                  </p>
                  <button onClick={() => setView("geographic")} className="btn-ghost mt-4 text-sm">
                    Back to map
                  </button>
                </div>
              </div>
            )}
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
