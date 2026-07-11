"use client";

import { useState, useEffect } from "react";
import { Loader2, AlertTriangle } from "lucide-react";
import {
  CITIES,
  PROVINCES,
  SCENARIOS,
  SCENARIO_LABELS,
  SCENARIO_REF_TEMP,
  TEMP_RANGES,
  type Scenario,
  type ScenarioRequest,
  type Plant,
  fetchPlants,
} from "@/lib/api";

// ── Shared form field styles ──────────────────────────────────────────────────
const SEL =
  "w-full rounded-lg border border-line bg-elevated px-2.5 py-1.5 text-xs text-fg " +
  "focus:border-amber/60 focus:outline-none focus:ring-1 focus:ring-amber/40";
const INP = SEL;
const LBL = "block text-[10px] font-semibold uppercase tracking-wider text-faint mb-1";

// ── Scenario + temperature sub-form (shared across tool types) ───────────────

function ScenarioAndTemp({
  scenario,
  setScenario,
  tempC,
  setTempC,
}: {
  scenario: Scenario;
  setScenario: (s: Scenario) => void;
  tempC: number;
  setTempC: (t: number) => void;
}) {
  const refTemp = SCENARIO_REF_TEMP[scenario];
  const range   = TEMP_RANGES[scenario];

  return (
    <>
      <div>
        <label className={LBL}>Demand scenario</label>
        <select
          className={SEL}
          value={scenario}
          onChange={(e) => setScenario(e.target.value as Scenario)}
        >
          {SCENARIOS.map((s) => (
            <option key={s} value={s}>
              {SCENARIO_LABELS[s]}
            </option>
          ))}
        </select>
      </div>

      {refTemp !== undefined && range && (
        <div>
          <label className={LBL}>
            Ambient temperature — {tempC}°C
            {tempC === refTemp && (
              <span className="ml-1 text-faint">(ref, no adj.)</span>
            )}
          </label>
          <input
            type="range"
            min={range[0]}
            max={range[1]}
            step={1}
            value={tempC}
            onChange={(e) => setTempC(Number(e.target.value))}
            className="w-full accent-amber"
          />
          <div className="mt-0.5 flex justify-between text-[10px] text-faint">
            <span>{range[0]}°C</span>
            <span className="text-muted">
              {tempC === refTemp
                ? `= ref (${refTemp}°C)`
                : `${tempC > refTemp ? "+" : ""}${tempC - refTemp}°C vs ${refTemp}°C ref`}
            </span>
            <span>{range[1]}°C</span>
          </div>
          <p className="mt-1 text-[10px] leading-relaxed text-faint">
            measured — NPCC hourly demand + REWDP 6-city temperature
            (Pakistan), 377 MW/°C, R² = 0.71 (bin means, 26–40°C).
          </p>
        </div>
      )}

      {scenario === "night_peak" && (
        <p className="rounded-md border border-line bg-elevated px-2.5 py-2 text-[10px] leading-relaxed text-faint">
          Temperature driver not applied for night_peak — the 17-month
          NPCC/REWDP overlap is warm-season-heavy, so a winter-evening
          slope can&apos;t be reliably estimated (and Pakistani heating
          demand is negligible).
        </p>
      )}
    </>
  );
}

// ── ADD PLANT form ────────────────────────────────────────────────────────────

function AddPlantForm({
  fuel,
  onSubmit,
  loading,
}: {
  fuel: "solar" | "wind";
  onSubmit: (req: ScenarioRequest) => void;
  loading: boolean;
}) {
  const [cityIdx, setCityIdx]     = useState(fuel === "solar" ? 1 : 7); // Multan / Jhimpir default
  const [capacity, setCapacity]   = useState(500);
  const [scenario, setScenario]   = useState<Scenario>("peak");
  const [tempC, setTempC]         = useState(SCENARIO_REF_TEMP["peak"]!);

  const city = CITIES[cityIdx];

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const refTemp = SCENARIO_REF_TEMP[scenario];
    const usesTemp = refTemp !== undefined && tempC !== refTemp;
    onSubmit({
      action: {
        type:        "ADD_PLANT",
        fuel,
        capacity_mw: capacity,
        lat:         city.lat,
        lon:         city.lon,
        name:        `Proposed ${capacity} MW ${fuel} near ${city.label.split(" (")[0]}`,
      },
      scenario,
      temperature_c: usesTemp ? tempC : null,
    });
  }

  return (
    <form onSubmit={handleSubmit} className="mt-3 space-y-3">
      <div>
        <label className={LBL}>Location</label>
        <select
          className={SEL}
          value={cityIdx}
          onChange={(e) => setCityIdx(Number(e.target.value))}
        >
          {CITIES.map((c, i) => (
            <option key={c.label} value={i}>
              {c.label}
            </option>
          ))}
        </select>
        <p className="mt-0.5 text-[10px] text-faint tabular-nums">
          {city.lat.toFixed(3)}° N, {city.lon.toFixed(3)}° E.
          Click-to-place on the map is coming next.
        </p>
      </div>

      <div>
        <label className={LBL}>Nameplate capacity (MW)</label>
        <input
          type="number"
          min={50}
          max={10000}
          step={50}
          value={capacity}
          onChange={(e) => setCapacity(Number(e.target.value))}
          className={INP}
        />
      </div>

      <ScenarioAndTemp
        scenario={scenario}
        setScenario={(s) => {
          setScenario(s);
          setTempC(SCENARIO_REF_TEMP[s] ?? 25);
        }}
        tempC={tempC}
        setTempC={setTempC}
      />

      <SubmitBtn loading={loading} label={`Add ${fuel} farm`} />
    </form>
  );
}

// ── RETIRE PLANT form ─────────────────────────────────────────────────────────

function RetirePlantForm({
  onSubmit,
  loading,
}: {
  onSubmit: (req: ScenarioRequest) => void;
  loading: boolean;
}) {
  const [plants, setPlants]     = useState<Plant[]>([]);
  const [fetching, setFetching] = useState(true);
  const [fetchErr, setFetchErr] = useState<string | null>(null);
  const [plantIdx, setPlantIdx] = useState(0);
  const [scenario, setScenario] = useState<Scenario>("peak");
  const [tempC, setTempC]       = useState(SCENARIO_REF_TEMP["peak"]!);

  useEffect(() => {
    fetchPlants()
      .then((list) => {
        // Sort by capacity desc so biggest plants are first
        const sorted = [...list].sort(
          (a, b) => (b.capacity_mw ?? 0) - (a.capacity_mw ?? 0)
        );
        setPlants(sorted);
        setFetching(false);
      })
      .catch((err: Error) => {
        setFetchErr(err.message);
        setFetching(false);
      });
  }, []);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const plant = plants[plantIdx];
    if (!plant) return;
    const refTemp = SCENARIO_REF_TEMP[scenario];
    const usesTemp = refTemp !== undefined && tempC !== refTemp;
    onSubmit({
      action: { type: "RETIRE_PLANT", plant_ref: plant.name },
      scenario,
      temperature_c: usesTemp ? tempC : null,
    });
  }

  if (fetching) {
    return (
      <div className="mt-3 flex items-center gap-2 text-xs text-muted">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        Loading plant list…
      </div>
    );
  }

  if (fetchErr) {
    return (
      <p className="mt-3 rounded-md border border-danger/30 bg-danger/5 px-2.5 py-2 text-xs text-danger">
        {fetchErr}
      </p>
    );
  }

  const plant = plants[plantIdx];

  return (
    <form onSubmit={handleSubmit} className="mt-3 space-y-3">
      <div>
        <label className={LBL}>Plant to retire</label>
        <select
          className={SEL}
          value={plantIdx}
          onChange={(e) => setPlantIdx(Number(e.target.value))}
        >
          {plants.map((p, i) => (
            <option key={p.name} value={i}>
              {p.name} ({p.capacity_mw?.toLocaleString() ?? "?"} MW)
            </option>
          ))}
        </select>
        {plant && (
          <p className="mt-0.5 text-[10px] text-faint capitalize">
            {plant.fuel_category ?? plant.fuel} ·{" "}
            {plant.capacity_mw?.toLocaleString() ?? "unknown"} MW nameplate
          </p>
        )}
      </div>

      <ScenarioAndTemp
        scenario={scenario}
        setScenario={(s) => {
          setScenario(s);
          setTempC(SCENARIO_REF_TEMP[s] ?? 25);
        }}
        tempC={tempC}
        setTempC={setTempC}
      />

      <SubmitBtn loading={loading} label="Retire plant" />
    </form>
  );
}

// ── RAISE DEMAND form ─────────────────────────────────────────────────────────

// Approximate peak provincial demand shares (from engine, for % mode preview)
const PROV_PEAK_MW: Record<string, number> = {
  Punjab:     14543,
  Sindh:      11708,
  KPK:         1653,
  Balochistan:  561,
  ICT:         1474,
  "AJK/GB":    210,
};

function RaiseDemandForm({
  onSubmit,
  loading,
}: {
  onSubmit: (req: ScenarioRequest) => void;
  loading: boolean;
}) {
  const [province, setProvince] = useState<string>("Punjab");
  const [mode, setMode]         = useState<"mw" | "pct">("mw");
  const [amount, setAmount]     = useState(500);
  const [scenario, setScenario] = useState<Scenario>("peak");
  const [tempC, setTempC]       = useState(SCENARIO_REF_TEMP["peak"]!);

  const baseMw   = PROV_PEAK_MW[province] ?? 1000;
  const deltaMw  = mode === "mw" ? amount : Math.round(baseMw * amount / 100);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const refTemp = SCENARIO_REF_TEMP[scenario];
    const usesTemp = refTemp !== undefined && tempC !== refTemp;
    onSubmit({
      action: { type: "ADD_DEMAND", demand_mw: deltaMw, province },
      scenario,
      temperature_c: usesTemp ? tempC : null,
    });
  }

  return (
    <form onSubmit={handleSubmit} className="mt-3 space-y-3">
      <div>
        <label className={LBL}>Province</label>
        <select
          className={SEL}
          value={province}
          onChange={(e) => setProvince(e.target.value)}
        >
          {PROVINCES.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className={LBL}>Specify as</label>
        <div className="flex rounded-lg border border-line overflow-hidden text-xs">
          {(["mw", "pct"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`flex-1 py-1.5 font-semibold transition-colors ${
                mode === m
                  ? "bg-amber text-ink"
                  : "bg-elevated text-muted hover:bg-line"
              }`}
            >
              {m === "mw" ? "MW" : "% of demand"}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className={LBL}>
          {mode === "mw" ? "Additional demand (MW)" : "Increase (%)"}
        </label>
        <input
          type="number"
          min={1}
          max={mode === "mw" ? 20000 : 200}
          step={mode === "mw" ? 100 : 1}
          value={amount}
          onChange={(e) => setAmount(Number(e.target.value))}
          className={INP}
        />
        {mode === "pct" && (
          <p className="mt-0.5 text-[10px] tabular-nums text-faint">
            {amount}% of {province} peak ≈ {deltaMw.toLocaleString()} MW
          </p>
        )}
      </div>

      <ScenarioAndTemp
        scenario={scenario}
        setScenario={(s) => {
          setScenario(s);
          setTempC(SCENARIO_REF_TEMP[s] ?? 25);
        }}
        tempC={tempC}
        setTempC={setTempC}
      />

      <SubmitBtn loading={loading} label="Add demand" />
    </form>
  );
}

// ── Shared submit button ──────────────────────────────────────────────────────

function SubmitBtn({ loading, label }: { loading: boolean; label: string }) {
  return (
    <button
      type="submit"
      disabled={loading}
      className="btn-primary w-full text-xs disabled:opacity-60 disabled:cursor-not-allowed"
    >
      {loading ? (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Running…
        </>
      ) : (
        label
      )}
    </button>
  );
}

// ── Exported compound component ───────────────────────────────────────────────

export type ToolId = "solar" | "wind" | "retire" | "demand";

export function ScenarioForm({
  tool,
  onSubmit,
  loading,
}: {
  tool: ToolId;
  onSubmit: (req: ScenarioRequest) => void;
  loading: boolean;
}) {
  return (
    <div className="mt-3 rounded-xl border border-amber/30 bg-amber/5 px-3 pb-3 pt-2">
      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-amber">
        <AlertTriangle className="h-3 w-3" strokeWidth={2} />
        {tool === "solar" && "Add solar farm"}
        {tool === "wind" && "Add wind corridor"}
        {tool === "retire" && "Retire a plant"}
        {tool === "demand" && "Raise provincial demand"}
      </div>

      {(tool === "solar" || tool === "wind") && (
        <AddPlantForm fuel={tool} onSubmit={onSubmit} loading={loading} />
      )}
      {tool === "retire" && (
        <RetirePlantForm onSubmit={onSubmit} loading={loading} />
      )}
      {tool === "demand" && (
        <RaiseDemandForm onSubmit={onSubmit} loading={loading} />
      )}
    </div>
  );
}
