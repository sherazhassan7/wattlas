"use client";

import { useState, useEffect } from "react";
import { featureName } from "@/lib/i18n/feature-names";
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
import { InfoTip } from "./info-tip";

// ── Shared form field styles ──────────────────────────────────────────────────
/* Focus takes the ACTIVE TOOL's colour, via a --tool custom property set on the
   form wrapper. So the form you are filling in is visibly the same object as the
   chip you clicked, and it is the map's colour for that thing in both places. */
const SEL =
  "w-full rounded-[3px] border border-line bg-elevated px-2.5 py-1.5 text-xs text-fg " +
  "focus:border-[var(--tool)] focus:outline-none";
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
        <label className={`${LBL} flex items-center gap-1`}>
          Season / time of day
          <InfoTip text="Which demand situation to test against: a hot summer afternoon, a winter evening, or a typical day across the year." />
        </label>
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
          <label className={`${LBL} flex items-center gap-1`}>
            <span className="normal-case">Temperature · {tempC}°C</span>
            {tempC === refTemp && (
              <span className="text-faint normal-case">(baseline)</span>
            )}
            <InfoTip text="Hotter weather pushes demand up (fans, air-conditioning). Model: about 377 MW more per °C, fit on Pakistan demand vs temperature (R² 0.71, 26–40°C)." />
          </label>
          <input
            type="range"
            min={range[0]}
            max={range[1]}
            step={1}
            value={tempC}
            onChange={(e) => setTempC(Number(e.target.value))}
            className="w-full accent-[var(--tool)]"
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
        </div>
      )}

      {scenario === "night_peak" && (
        <p className="rounded-[3px] border border-line bg-elevated px-2.5 py-2 text-[11px] leading-relaxed text-faint">
          No temperature control for winter evenings: heating barely moves
          Pakistan&apos;s demand, so there isn&apos;t a reliable weather effect
          to model here.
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
        <label className={`${LBL} flex items-center gap-1`}>
          Size (MW)
          <InfoTip text="MW = megawatts, a measure of power output. A large power plant is around 1,000 MW." />
        </label>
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

      <SubmitBtn loading={loading} label={`Add ${fuel} farm to plan`} />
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
      <p className="mt-3 rounded-[3px] border border-danger/30 bg-danger/5 px-2.5 py-2 text-xs text-danger">
        {fetchErr}
      </p>
    );
  }

  const plant = plants[plantIdx];

  return (
    <form onSubmit={handleSubmit} className="mt-3 space-y-3">
      <div>
        <label className={LBL}>Plant to close</label>
        <select
          className={SEL}
          value={plantIdx}
          onChange={(e) => setPlantIdx(Number(e.target.value))}
        >
          {/* Keyed by index, not by name. Two entries in the fleet genuinely
              share a name - there are two Kurram Garhi units - and keying on it
              made React treat them as one option, so one of the two could not
              be selected and could not be retired. The value is already the
              index, so this is the key it should always have had. */}
          {plants.map((p, i) => (
            <option key={i} value={i}>
              {featureName(p.name)} ({p.capacity_mw?.toLocaleString("en-PK") ?? "?"} MW)
            </option>
          ))}
        </select>
        {plant && (
          <p className="mt-0.5 text-[10px] text-faint capitalize">
            {plant.fuel_category ?? plant.fuel} ·{" "}
            {plant.capacity_mw?.toLocaleString("en-PK") ?? "unknown"} MW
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

      <SubmitBtn loading={loading} label="Add closure to plan" />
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
        <label className={LBL}>Enter as</label>
        <div className="flex overflow-hidden rounded-[3px] border border-line text-xs">
          {(["mw", "pct"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              /* Tint via color-mix, NOT `bg-[var(--tool)]/20`: Tailwind cannot
                 apply an alpha modifier to an arbitrary var(), so that compiled
                 to nothing and the selected segment was invisible. */
              style={
                mode === m
                  ? { backgroundColor: "color-mix(in srgb, var(--tool) 22%, transparent)" }
                  : undefined
              }
              className={`flex-1 py-1.5 font-semibold transition-colors ${
                mode === m ? "text-fg" : "bg-elevated text-muted hover:bg-line"
              }`}
            >
              {m === "mw" ? "MW" : "% of demand"}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className={LBL}>
          {mode === "mw" ? "Extra demand (MW)" : "Increase (%)"}
        </label>
        <input
          type="number"
          // min has to sit on the step grid, or the default value is off-grid
          // and the browser blocks submit without showing anything.
          min={mode === "mw" ? 100 : 1}
          max={mode === "mw" ? 20000 : 200}
          step={mode === "mw" ? 100 : 1}
          value={amount}
          onChange={(e) => setAmount(Number(e.target.value))}
          className={INP}
        />
        {mode === "pct" && (
          <p className="mt-0.5 text-[10px] tabular-nums text-faint">
            {amount}% of {province} peak ≈ {deltaMw.toLocaleString("en-PK")} MW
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

      <SubmitBtn loading={loading} label="Add demand to plan" />
    </form>
  );
}

// ── ADD BATTERY form ──────────────────────────────────────────────────────────

function AddBatteryForm({
  onSubmit,
  loading,
}: {
  onSubmit: (req: ScenarioRequest) => void;
  loading: boolean;
}) {
  const [province, setProvince] = useState<string>("Punjab");
  const [powerMw, setPowerMw]   = useState(1000);
  const [duration, setDuration] = useState(4);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    onSubmit({
      // Batteries are evaluated at the evening peak - the hour where firm
      // capacity is the only thing that moves the shortfall.
      action: {
        type: "ADD_BATTERY",
        power_mw: powerMw,
        duration_h: duration,
        province,
      },
      scenario: "peak",
      temperature_c: null,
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
        <label className={`${LBL} flex items-center gap-1`}>
          Power (MW)
          <InfoTip text="Discharge rating: how much of the evening shortfall the battery can cover at once." />
        </label>
        <input
          type="number"
          min={50}
          max={10000}
          step={50}
          value={powerMw}
          onChange={(e) => setPowerMw(Number(e.target.value))}
          className={INP}
        />
      </div>

      <div>
        <label className={`${LBL} flex items-center gap-1`}>
          Duration (hours)
          <InfoTip text="Energy = power x hours. Power sets how much shortfall it covers; hours set how long it lasts across the 21:00-02:00 evening window." />
        </label>
        <div className="flex overflow-hidden rounded-[3px] border border-line text-xs">
          {[1, 2, 4, 6].map((h) => (
            <button
              key={h}
              type="button"
              onClick={() => setDuration(h)}
              style={
                duration === h
                  ? { backgroundColor: "color-mix(in srgb, var(--tool) 22%, transparent)" }
                  : undefined
              }
              className={`flex-1 py-1.5 font-semibold transition-colors ${
                duration === h ? "text-fg" : "bg-elevated text-muted hover:bg-line"
              }`}
            >
              {h} h
            </button>
          ))}
        </div>
        <p className="mt-0.5 text-[10px] tabular-nums text-faint">
          {(powerMw * duration).toLocaleString("en-PK")} MWh · evaluated at the
          summer evening peak (23:00)
        </p>
      </div>

      <SubmitBtn loading={loading} label="Add battery to plan" />
    </form>
  );
}

// ── Shared submit button ──────────────────────────────────────────────────────

function SubmitBtn({ loading, label, disabled }: { loading: boolean; label: string; disabled?: boolean }) {
  return (
    <button
      type="submit"
      disabled={loading || disabled}
      /* Ink fill rather than `.btn-primary`. The brand accent is burnt orange in
         light mode, which shouted over the form and read as decoration; and the
         tool colour cannot back the button either (white on the solar gold is
         about 1.9:1). Text/background inverted from the page is neutral, always
         high-contrast, and leaves the tool colour to mean one thing: which
         scenario you are editing. */
      className="w-full rounded-[3px] bg-fg px-3 py-2 text-xs font-semibold text-panel
                 transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60
                 inline-flex items-center justify-center gap-1.5"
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

function HeatwaveForm({
  onSubmit,
  loading,
}: {
  onSubmit: (req: ScenarioRequest) => void;
  loading: boolean;
}) {
  const [year, setYear] = useState<"today" | "2035" | "2050">("today");
  const [pathway, setPathway] = useState<"ssp245" | "ssp585">("ssp245");
  const [waveC, setWaveC] = useState(3);
  // CMIP6 JJA tasmax anomalies vs 1995-2014 (World Bank CCKP, model
  // median) - mirror of data/clean/climate_tasmax_projections.json
  const BASE: Record<string, Record<string, number>> = {
    ssp245: { "2035": 0.61, "2050": 1.3 },
    ssp585: { "2035": 0.76, "2050": 1.78 },
  };
  const base = year === "today" ? 0 : BASE[pathway][year];
  const total = base + waveC;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    onSubmit({
      action: { type: "HEATWAVE", delta_c: waveC, year, pathway },
      scenario: "peak",
      temperature_c: null,
    });
  }

  return (
    <form onSubmit={handleSubmit} className="mt-3 space-y-3">
      <div>
        <label className={LBL}>When</label>
        <div className="flex gap-1">
          {(["today", "2035", "2050"] as const).map((y) => (
            <button
              key={y}
              type="button"
              onClick={() => setYear(y)}
              aria-pressed={year === y}
              className={`flex-1 rounded-[3px] border px-2 py-1.5 text-xs ${
                year === y
                  ? "border-[var(--tool)] bg-elevated font-semibold text-fg"
                  : "border-line text-muted hover:text-fg"
              }`}
            >
              {y}
            </button>
          ))}
        </div>
      </div>
      {year !== "today" && (
        <div>
          <label className={LBL}>Emissions pathway</label>
          <div className="flex gap-1">
            {(
              [
                ["ssp245", "SSP2-4.5 (middle road)"],
                ["ssp585", "SSP5-8.5 (high)"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setPathway(id)}
                aria-pressed={pathway === id}
                className={`flex-1 rounded-[3px] border px-2 py-1.5 text-[11px] ${
                  pathway === id
                    ? "border-[var(--tool)] bg-elevated font-semibold text-fg"
                    : "border-line text-muted hover:text-fg"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      <div>
        <label className={LBL}>{`Heatwave on top: +${waveC.toFixed(1)}\u00b0C`}</label>
        <input
          type="range"
          min={0}
          max={5}
          step={0.5}
          value={waveC}
          onChange={(e) => setWaveC(Number(e.target.value))}
          className="w-full accent-[var(--tool)]"
        />
      </div>
      <p className="text-[11px] leading-snug text-muted">
        {year === "today"
          ? `+${total.toFixed(1)}\u00b0C above the 33\u00b0C summer-peak reference.`
          : `+${total.toFixed(1)}\u00b0C total: ${base.toFixed(1)}\u00b0C of projected ${year} warming (CMIP6 median) plus the ${waveC.toFixed(1)}\u00b0C heatwave.`}
      </p>
      <SubmitBtn
        loading={loading}
        label="Add heatwave to plan"
        disabled={total <= 0}
      />
    </form>
  );
}

function FloodForm({
  onSubmit,
  loading,
}: {
  onSubmit: (req: ScenarioRequest) => void;
  loading: boolean;
}) {
  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    onSubmit({
      action: { type: "FLOOD_2022" },
      scenario: "august_peak",
      temperature_c: null,
    });
  }
  return (
    <form onSubmit={handleSubmit} className="mt-3 space-y-3">
      <p className="text-[11px] leading-snug text-muted">
        Puts the 2022 flood-peak water (UNOSAT, late Aug {"\u2013"} early
        Sep) back on the grid at the measured August peak, with August
        demand and hydro: 27 stations at surveyed locations go under, and
        the demand they serve, an estimated 2,797 MW, mostly Sindh, loses
        supply. Plants in the water go offline or run at half power, and
        corridors through flooded stations carry half their rating
        (estimated), so power can also stop moving between regions. The
        water and the damage go on the map with the result.
      </p>
      <SubmitBtn loading={loading} label="Add 2022 floods to plan" />
    </form>
  );
}

function DroughtForm({
  onSubmit,
  loading,
}: {
  onSubmit: (req: ScenarioRequest) => void;
  loading: boolean;
}) {
  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    onSubmit({
      action: { type: "DROUGHT" },
      scenario: "peak",
      temperature_c: null,
    });
  }
  return (
    <form onSubmit={handleSubmit} className="mt-3 space-y-3">
      <p className="text-[11px] leading-snug text-muted">
        Drops every dam to its worst recorded June: 2022, when
        hydro ran at 44% of installed capacity against 65% in June 2025
        (NEPRA generation and capacity figures). About 2,300 MW less at
        the evening peak.
      </p>
      <SubmitBtn loading={loading} label="Add drought to plan" />
    </form>
  );
}

function WorstCaseForm({
  onRunWorstYear,
  loading,
}: {
  onRunWorstYear?: () => void;
  loading: boolean;
}) {
  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    onRunWorstYear?.();
  }
  return (
    <form onSubmit={handleSubmit} className="mt-3 space-y-3">
      <p className="text-[11px] leading-snug text-muted">
        A worst-case climate year hits twice, so this runs two moments
        rather than one impossible season: <strong>June</strong>, when
        drought (hydro at its 2022 low) and a 2050 SSP5-8.5 heatwave hit
        the 11pm peak; and <strong>August</strong>, when 2022-scale floods
        arrive after the monsoon has refilled the dams, with measured
        August demand and August hydro, where the harm is disconnection,
        not shortfall.
      </p>
      <SubmitBtn loading={loading} label="Run the worst-case year" />
    </form>
  );
}

export type ToolId = "solar" | "wind" | "retire" | "demand" | "battery" | "heatwave" | "flood" | "drought" | "worst" | "losses";

export function ScenarioForm({
  tool,
  color,
  onSubmit,
  onRunWorstYear,
  loading,
}: {
  tool: ToolId;
  /** The tool's map colour, from SCENARIO_TOOLS. Drives the rule and the focus. */
  color: string;
  onSubmit: (req: ScenarioRequest) => void;
  /** the worst-case year runs directly (two solves), not via the plan */
  onRunWorstYear?: () => void;
  loading: boolean;
}) {
  return (
    /* Was a tinted amber card with a warning triangle on it. Neither was right:
       nothing here is a warning, it is a form, and the tint made a routine input
       panel shout. Now it is a plain block hung off a rule in the tool's own
       colour, which is the same colour as the chip that opened it and the same
       colour that thing has on the map. */
    <div
      className="mt-3 border-l-2 pl-3"
      style={{ ["--tool" as string]: color, borderColor: color }}
    >
      <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
        {tool === "solar" && "Add a solar farm"}
        {tool === "wind" && "Add a wind farm"}
        {tool === "retire" && "Close a power plant"}
        {tool === "demand" && "Add electricity demand"}
        {tool === "battery" && "Add battery storage"}
        {tool === "heatwave" && "Run a heatwave"}
        {tool === "flood" && "Repeat the 2022 floods"}
        {tool === "drought" && "Run a drought year"}
        {tool === "worst" && "Run a worst-case climate year"}
        {tool === "losses" && "Cut losses to NEPRA target"}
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
      {tool === "battery" && (
        <AddBatteryForm onSubmit={onSubmit} loading={loading} />
      )}
      {tool === "heatwave" && (
        <HeatwaveForm onSubmit={onSubmit} loading={loading} />
      )}
      {tool === "flood" && (
        <FloodForm onSubmit={onSubmit} loading={loading} />
      )}
      {tool === "drought" && (
        <DroughtForm onSubmit={onSubmit} loading={loading} />
      )}
      {tool === "worst" && (
        <WorstCaseForm onRunWorstYear={onRunWorstYear} loading={loading} />
      )}
      {tool === "losses" && (
        <CutLossesForm onSubmit={onSubmit} loading={loading} />
      )}
    </div>
  );
}

// ── Cut losses to NEPRA target ───────────────────────────────────────────────

interface LossRowLite {
  disco: string;
  excess_pts: number;
  impact_rs_bn: number | null;
  in_scenario: boolean;
}

function CutLossesForm({
  onSubmit,
  loading,
}: {
  onSubmit: (req: ScenarioRequest) => void;
  loading: boolean;
}) {
  const [rows, setRows] = useState<LossRowLite[] | null>(null);
  const [all, setAll] = useState(true);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  useEffect(() => {
    fetch("/data/disco_losses.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) =>
        setRows(
          j
            ? (j.discos as LossRowLite[])
                .filter((d) => d.in_scenario)
                .sort((a, b) => b.excess_pts - a.excess_pts)
            : []
        )
      )
      .catch(() => setRows([]));
  }, []);

  function togglePick(name: string) {
    setAll(false);
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const discos = all ? undefined : Array.from(picked);
    onSubmit({
      action: { type: "CUT_LOSSES", ...(discos ? { discos } : {}) },
      scenario: "peak",
      temperature_c: null,
    });
  }

  const nothing = !all && picked.size === 0;
  return (
    <form onSubmit={handleSubmit} className="mt-3 space-y-3">
      <p className="text-[11px] leading-snug text-muted">
        Brings T&amp;D losses down to NEPRA&apos;s allowed level in the
        companies you pick (FY25 actual vs allowed, NEPRA SIR 2025). Half
        the excess becomes paid demand and half disappears once people
        pay, so the 11pm peak shrinks by half the excess (estimated
        split). The yearly saving is NEPRA&apos;s own valuation of the
        units lost beyond target.
      </p>
      <label className="flex cursor-pointer items-center gap-2 text-xs text-fg">
        <input
          type="checkbox"
          checked={all}
          onChange={() => {
            setAll((v) => !v);
            setPicked(new Set());
          }}
        />
        All DISCOs with losses above target
      </label>
      {!all && (
        <div className="grid grid-cols-2 gap-1">
          {(rows ?? []).map((d) => (
            <label
              key={d.disco}
              className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-[11px] text-fg hover:bg-elevated"
            >
              <input
                type="checkbox"
                checked={picked.has(d.disco)}
                onChange={() => togglePick(d.disco)}
              />
              {d.disco}
              <span className="ml-auto tabular-nums text-faint">
                +{d.excess_pts.toFixed(1)} pts
              </span>
            </label>
          ))}
          {rows === null && (
            <p className="col-span-2 text-[11px] text-faint">
              Loading loss data…
            </p>
          )}
        </div>
      )}
      <p className="text-[10px] leading-snug text-faint">
        TESCO is already below its target and HAZECO has no separate NEPRA
        figure; neither can be cut here.
      </p>
      <SubmitBtn
        loading={loading}
        disabled={nothing}
        label="Add loss cut to plan"
      />
    </form>
  );
}
