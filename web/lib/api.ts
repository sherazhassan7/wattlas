/**
 * Typed client for the Wattlas FastAPI backend.
 * Locally: ./run-backend.sh serves it on http://localhost:8000.
 * In production: set NEXT_PUBLIC_API_BASE to the deployed backend URL
 * (e.g. https://wattlas-api.onrender.com) at build time.
 */

export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:8000";

const BACKEND_HELP =
  process.env.NEXT_PUBLIC_API_BASE
    ? "The scenario engine is starting up or briefly unreachable. " +
      "Wait a few seconds and run it again."
    : "Cannot reach the backend. Start it from the project root:\n" +
      "  ./run-backend.sh   (starts the engine API on localhost:8000)";

// ── Domain constants (mirror of regional_balance.py) ─────────────────────────

export const SCENARIOS = ["peak", "night_peak", "average"] as const;
/** august_peak is the measured monsoon binding hour: the worst-case year's
    August moment and the standalone flood scenario both run at it. It is
    not in the user-facing scenario picker. */
export type Scenario = (typeof SCENARIOS)[number] | "august_peak";

export const SCENARIO_LABELS: Record<Scenario, string> = {
  peak:       "Summer evening peak (~23:00)",
  night_peak: "Winter evening peak (incl. derived KE estimate)",
  average:    "Annual average",
  august_peak: "August monsoon peak (measured binding hour)",
};

/** Reference temperature for each scenario (°C). night_peak excluded.
    peak = 33°C: demand-weighted REWDP temp at the analogous 22-Jul-2024 23:00
    peak hour (derived - the Jun-2025 anchor lies outside the REWDP window). */
export const SCENARIO_REF_TEMP: Partial<Record<Scenario, number>> = {
  peak:    33,
  average: 25,
};

/** Slider min/max for each scenario that supports a temp override.
    peak capped at 38°C - evening peaks observed at 30–34°C; above ~34 is
    extrapolation within the regression's 26–40°C fit band. */
export const TEMP_RANGES: Partial<Record<Scenario, [number, number]>> = {
  peak:    [26, 38],
  average: [15, 38],
};

export const PROVINCES = [
  "Punjab", "Sindh", "KPK", "Balochistan", "ICT", "AJK/GB",
] as const;

/** Pakistan city reference points for plant placement (city dropdown). */
export const CITIES = [
  { label: "Lahore (Punjab)",         lat: 31.549, lon: 74.343 },
  { label: "Multan (Punjab)",          lat: 30.157, lon: 71.524 },
  { label: "Faisalabad (Punjab)",      lat: 31.418, lon: 73.079 },
  { label: "Bahawalpur (Punjab)",      lat: 29.395, lon: 71.683 },
  { label: "Sialkot (Punjab)",         lat: 32.492, lon: 74.536 },
  { label: "Karachi (Sindh)",          lat: 24.861, lon: 67.010 },
  { label: "Hyderabad (Sindh)",        lat: 25.396, lon: 68.374 },
  { label: "Jhimpir (Sindh, wind)",   lat: 25.020, lon: 68.065 },
  { label: "Sukkur (Sindh)",           lat: 27.705, lon: 68.857 },
  { label: "Peshawar (KPK)",           lat: 34.008, lon: 71.579 },
  { label: "Abbottabad (KPK)",         lat: 34.149, lon: 73.208 },
  { label: "Quetta (Balochistan)",     lat: 30.183, lon: 67.000 },
  { label: "Gwadar (Balochistan)",     lat: 25.123, lon: 62.325 },
  { label: "Islamabad (ICT)",          lat: 33.720, lon: 73.060 },
  { label: "Muzaffarabad (AJK/GB)",    lat: 34.370, lon: 73.471 },
  { label: "Gilgit (AJK/GB)",          lat: 35.921, lon: 74.308 },
] as const;

// ── Response types ────────────────────────────────────────────────────────────

export interface ProvinceRow {
  province:             string;
  nameplate_mw:         number;
  avail_mw:             number;
  demand_mw:            number;
  balance_mw:           number;
  balance_pct:          number | null;
  status:               "SURPLUS" | "DEFICIT";
  transfer_mw:          number;
  delivered_balance_mw: number;
}

/** Corridor stress row - required transfer (zonal balance model) vs measured
    cut-set capacity (PSS/E). Zonal estimate, NOT solved line flow; the API's
    corridor_model string carries the full label. */
export interface CorridorRow {
  corridor:     string;
  kind:         "ac" | "hvdc";
  required_mw:  number;
  capacity:     number;
  capacity_min: number;
  capacity_max: number;
  utilization:  number;
  /** share of capacity the 2022 floods remove (0.5 = halved). Estimated. */
  flood_derated?: number;
}

/** One plant the 2022 flood extent takes offline or derates. Estimated. */
export interface FloodPlant {
  name:        string | null;
  fuel:        string;
  capacity_mw: number;
  lat:         number;
  lon:         number;
  impact:      "offline" | "derated_50";
}

/** Zone balance for the map's province shading - the engine's province rows
    aggregated to the 5 corridor-model zones (ICT folded into Punjab).
    delivered_balance_mw = balance after the proportional transfer pool. */
export interface ZoneBalance {
  zone:                 string;
  avail_mw:             number;
  demand_mw:            number;
  balance_mw:           number;
  transfer_mw:          number;
  delivered_balance_mw: number;
}

export interface ScenarioResponse {
  scenario:            string;
  scenario_label:      string;
  action_desc:         string;
  /** one entry per change, in the order applied */
  actions?:            AppliedAction[];
  temperature_c:       number | null;
  temp_delta_mw:       number | null;
  temp_label:          string | null;
  effective_demand_mw: number;
  system_before_mw:    number;
  system_after_mw:     number;
  system_delta_mw:     number;
  narrative:           string;
  warnings:            string[];
  transfer_model:      string;
  provinces_before:    ProvinceRow[];
  provinces_after:     ProvinceRow[];
  corridors_before?:   CorridorRow[];
  corridors_after?:    CorridorRow[];
  zones_before?:       ZoneBalance[];
  zones_after?:        ZoneBalance[];
  corridor_model?:     string;
  /* ADD_BATTERY only: evening-window curve + solar contrast (derived) */
  battery?:            BatteryBlock | null;
  batteries?:          BatteryBlock[];
  /* CO2 at the scenario hour, before and after (derived: merit dispatch
     over the same availability-derated fleet as the balance) */
  emissions?:          EmissionsBlock | null;
  /* hourly load-shedding comparison when the solved day runs short */
  load_shedding?:      LoadSheddingBlock | null;
}

export interface EmissionsBlock {
  before_t_per_h:     number;
  after_t_per_h:      number;
  delta_t_per_h:      number;
  before_intensity:   number | null;
  after_intensity:    number | null;
  all_running_before: boolean;
  all_running_after:  boolean;
  label:              string;
}

/** Static fallback for the corridor layer (web/public/data/corridor_stress.json),
    used when the backend is offline. Produced by analysis/corridor_stress.py. */
export interface CorridorStressStatic {
  label: string;
  scenarios: { id: string; label: string; time: string; demand_mw: number }[];
  actions: { id: string; label: string }[];
  entries: Record<string, Record<string, {
    corridors: CorridorRow[];
    provinces: Record<string, {
      balance_mw: number; transfer_mw: number;
      demand_mw: number; avail_mw: number;
    }>;
    zones: ZoneBalance[];
  }>>;
}

export interface Plant {
  name:          string;
  ef_tco2_per_mwh?: number;
  ef_tier?:      string | null;
  ef_basis?:     string;
  fuel:          string;
  fuel_category: string | null;
  dual_fuel:     boolean | null;
  capacity_mw:   number | null;
  lat:           number | null;
  lon:           number | null;
  source:        string | null;
}

// ── Request action types ──────────────────────────────────────────────────────

export interface AddPlantAction {
  type:        "ADD_PLANT";
  fuel:        string;
  capacity_mw: number;
  lat:         number;
  lon:         number;
  name?:       string;
}

export interface RetirePlantAction {
  type:      "RETIRE_PLANT";
  plant_ref: string;
}

export interface AddDemandAction {
  type:      "ADD_DEMAND";
  demand_mw: number;
  province:  string;
}

export interface AddBatteryAction {
  type:       "ADD_BATTERY";
  power_mw:   number;
  duration_h: number;
  province:   string;
}

export interface HeatwaveAction {
  type:     "HEATWAVE";
  /** heatwave on top of the year's baseline warming, 0-5 degC */
  delta_c:  number;
  year?:    "today" | "2035" | "2050";
  pathway?: "ssp245" | "ssp585";
}

export interface FloodAction {
  type: "FLOOD_2022";
}

export interface DroughtAction {
  type: "DROUGHT";
}

/** Cut T&D losses to the NEPRA target. Omit `discos` for every DISCO
    with losses above target. Half the excess becomes paid demand, half
    disappears (estimated split). */
export interface CutLossesAction {
  type: "CUT_LOSSES";
  discos?: string[];
}

export type Action =
  | DroughtAction
  | FloodAction
  | HeatwaveAction
  | CutLossesAction
  | AddPlantAction
  | RetirePlantAction
  | AddDemandAction
  | AddBatteryAction;

// ── Battery evening-window block (ADD_BATTERY responses only) ────────────────

export interface BatteryBlock {
  window: string;
  hours: string[];
  demand_mw: number[];
  capability_mw: number;
  shortfall_before_mw: number[];
  shortfall_after_mw: number[];
  dispatch_mw: number[];
  energy_mwh: number;
  energy_used_mwh: number;
  unserved_energy_before_mwh: number;
  unserved_energy_after_mwh: number;
  charging: {
    required_draw_mw: number;
    daytime_surplus_mw: number;
    sufficient: boolean;
    note: string;
  };
  label: string;
  solar_contrast: {
    capacity_mw: number;
    battery_delta_mw: number;
    solar_delta_mw: number;
    note: string;
  };
}

export interface ScenarioRequest {
  /** A stack of changes, applied cumulatively and solved once. */
  actions?:      Action[];
  /** One change. Kept because the backend still accepts it. */
  action?:       Action;
  scenario:      Scenario;
  temperature_c?: number | null;
}

/** One change as the engine applied it. No MW attribution: with changes that
    interact, a per-change number is not a well-defined quantity. */
export interface AppliedAction {
  index:    number;
  type:     string;
  province: string | null;
  desc:     string;
  sentence: string;
  /** input magnitudes the action itself stated (not output attribution) */
  exposed_mw?:      number;
  stations_offline?: number;
  demand_rise_mw?:  number;
  supply_fall_mw?:  number;
  hydro_lost_mw?:   number;
  delta_c?:         number;
  drought_year?:    number;
  /* FLOOD_2022 supply side (estimated): what the water takes out */
  supply_cut_mw?:            number;
  plants_offline?:           number;
  plants_derated?:           number;
  plants_affected?:          FloodPlant[];
  corridor_cuts?:            { corridor: string; factor: number; via: string[] }[];
  corridor_capacity_cut_mw?: number;
  stations_flooded_names?:   string[];
  demand_stations_flooded?:  string[];
  /* CUT_LOSSES (estimated split; NEPRA SIR 2025 valuation) */
  discos?:        string[];
  per_disco?:     { disco: string; cut_mw: number; excess_pts: number;
                    rs_bn: number | null }[];
  demand_cut_mw?: number;
  rs_bn_saved?:   number;
}

// ── DISCO losses + load-shedding ─────────────────────────────────────────────

/** One DISCO's FY25 losses (web/public/data/disco_losses.json, derived
    from NEPRA SIR 2025; AT&C mixes FY25 T&D with FY24 recovery). */
export interface DiscoLossRow {
  disco:                 string;
  zone:                  string;
  peak_demand_mw:        number;
  actual_pct:            number;
  allowed_pct:           number;
  excess_pts:            number;
  atc_pct:               number;
  impact_rs_bn:          number | null;
  recovery_pct_fy2024:   number | null;
  recovery_pct_fy2025:   number | null;
  loss_basis:            string;
  in_scenario:           boolean;
}

export interface DiscoLossesFile {
  label:        string;
  atc_label:    string;
  atc_avg_pct:  number;
  sale_rate:    { rs_per_kwh: number; basis: string };
  discos:       DiscoLossRow[];
}

/** How cuts are shared: the hourly load-shedding comparison. Derived. */
export interface SheddingModeRow {
  disco:          string;
  atc_pct:        number;
  hours_per_day:  number;
  unserved_mwh:   number;
}

export interface LoadSheddingBlock {
  label:        string;
  atc_avg_pct:  number;
  sale_rate:    { rs_per_kwh: number; basis: string };
  modes: Record<"equal" | "loss_based", {
    discos: SheddingModeRow[];
    total_unserved_mwh: number;
    unpaid_avoided_rs_mn_day: number;
  }>;
  rs_saved_loss_based_vs_equal_mn_day: number;
  improvement_note: string;
}

// ── Fetch helpers ─────────────────────────────────────────────────────────────

/** Turn a non-OK response into a user-facing Error, distinguishing 429
    (rate limited) from 5xx (server error) from everything else. Always logs
    the real status and response body to the console for debugging. */
async function throwApiError(res: Response, endpoint: string): Promise<never> {
  const body = await res.text().catch(() => "");
  console.error(`[api] ${endpoint} failed: HTTP ${res.status}`, body);

  let detail = "";
  try {
    const parsed = JSON.parse(body);
    detail =
      typeof parsed.detail === "string"
        ? parsed.detail
        : JSON.stringify(parsed.detail ?? parsed);
  } catch {
    detail = body;
  }

  if (res.status === 429) {
    throw new Error(
      "You're sending requests a little too fast and got rate limited. " +
        "Wait a moment and try again."
    );
  }
  if (res.status >= 500) {
    throw new Error(
      `The engine hit a server error (HTTP ${res.status}). Try again; ` +
        "if it keeps failing, something is wrong on the backend."
    );
  }
  throw new Error(detail || `Request failed (HTTP ${res.status}).`);
}

export async function postScenario(req: ScenarioRequest): Promise<ScenarioResponse> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/scenario`, {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify(req),
    });
  } catch (e) {
    // fetch() itself rejected: network failure, DNS, CORS, cold start.
    console.error("[api] /scenario network failure:", e);
    throw new Error(BACKEND_HELP);
  }
  if (!res.ok) await throwApiError(res, "/scenario");
  return res.json();
}

export async function fetchPlants(): Promise<Plant[]> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/plants?has_capacity=true`);
  } catch (e) {
    console.error("[api] /plants network failure:", e);
    throw new Error(BACKEND_HELP);
  }
  if (!res.ok) await throwApiError(res, "/plants");
  const data = await res.json();
  return data.plants as Plant[];
}
