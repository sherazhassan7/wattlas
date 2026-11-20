"use client";

import { useEffect, useState, type ReactNode } from "react";
import { featureName } from "@/lib/i18n/feature-names";
import dynamic from "next/dynamic";
import {
  Sun,
  Wind,
  BatteryCharging,
  Cable,
  PowerOff,
  TrendingUp,
  Layers,
  X,
  Loader2,
  ChevronRight,
  Thermometer,
ThermometerSun, Waves, CloudOff, CloudLightning, Banknote } from "lucide-react";
import type { DamageOverlay, Selection } from "./grid-map";
import { ScenarioForm, type ToolId } from "./scenario-form";
import {
  ScenarioResults, WorstYearCard, describeAction,
  hasDamage, useBalanceBase, useFloodCut, useDiscoLosses,
  districtAlloc, discoUnservedFrom, type ShedMode,
} from "./scenario-results";
import { ScenarioHistory, type HistoryEntry } from "./scenario-history";
import { InfoTip } from "./info-tip";
import { PageCaveat } from "@/components/page-caveat";
import {
  postScenario,
  type Action,
  type Scenario,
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

const SitingView = dynamic(
  () => import("./siting-view").then((m) => m.SitingView),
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

// Map layers - plain names up front; the technical bit (voltage · source) rides
// in `tip`. `group` buckets them; `advanced` rows hide behind a "More lines"
// disclosure. IDs are unchanged (the map keys off them).
/* The engine solves at most this many changes in one run (it enforces the
   same limit and rejects more). */
const MAX_PLAN = 10;

/* The worst-case year's two moments. June: pre-monsoon scarcity. August:
   the monsoon binding hour (measured, 2024-08-01 00:00) with monsoon
   hydro, when the 2022 floods hit. */
const WORST_JUNE: Action[] = [
  { type: "DROUGHT" },
  { type: "HEATWAVE", delta_c: 3, year: "2050", pathway: "ssp585" },
];
const WORST_AUGUST: Action[] = [{ type: "FLOOD_2022" }];

/** A plain sentence for one pending change, before the engine has seen it. */
function planSentence(a: Action): string {
  switch (a.type) {
    case "ADD_PLANT":
      return `Add ${a.capacity_mw.toLocaleString("en-PK")} MW ${a.fuel}` +
        (a.name?.includes("near") ? ` ${a.name.slice(a.name.indexOf("near"))}` : "");
    case "ADD_BATTERY":
      return `Add a ${a.power_mw.toLocaleString("en-PK")} MW / ${a.duration_h} h battery in ${a.province}`;
    case "RETIRE_PLANT":
      return `Close ${a.plant_ref}`;
    case "FLOOD_2022":
      return "Repeat the 2022 floods";
    case "DROUGHT":
      return "Drought year: hydro at the 2022 low";
    case "CUT_LOSSES":
      return `Cut losses to NEPRA target (${
        a.discos?.length ? a.discos.join(", ") : "all DISCOs"
      })`;
    case "HEATWAVE":
      return `Heatwave: +${a.delta_c}\u00b0C${
        a.year && a.year !== "today"
          ? ` in ${a.year} (${a.pathway === "ssp585" ? "SSP5-8.5" : "SSP2-4.5"})`
          : " today"
      }`;
    case "ADD_DEMAND":
      return `Add ${a.demand_mw.toLocaleString("en-PK")} MW of demand in ${a.province}`;
    default:
      return "Change";
  }
}

const LAYER_GROUPS = ["Generation", "Stations", "Analysis", "Power lines", "Estimated"] as const;

const LAYERS = [
  { id: "plants",      group: "Generation",  label: "Power plants",              tip: "Every generating station, coloured by fuel · 231 plants", swatch: "#E8A13C", count: 231,   estimated: false, advanced: false },
  { id: "provinces",   group: "Analysis",    label: "Supply vs demand by province", tip: "Modelled: does each province make enough power for its own demand? Red = short, green = spare.", swatch: "#B23A2E", count: 5,  estimated: true,  advanced: false },
  { id: "climaterisk", group: "Analysis",   label: "Climate risk by district",  tip: "Derived index, equal weights: 2022 flood share + unserved MW at today's peak + extra MW without power in a worst-case climate year.", swatch: "#B23A2E", count: 160, estimated: true, advanced: false },
  { id: "flood2022",   group: "Analysis",    label: "2022 flood exposure",       tip: "The 2022 flood-peak water (UNOSAT VIIRS, late Aug-early Sep 2022, 74,836 km2). 27 grid stations at surveyed locations stood in it.", swatch: "#3E7FA8", count: 27, estimated: false, advanced: false },
  { id: "discolosses", group: "Analysis",    label: "Losses and theft by DISCO", tip: "FY25 T&D losses vs NEPRA's allowed target, per distribution company (NEPRA SIR 2025). Darker red = more power lost above target. 'Actual minus allowed' is the theft and admin-loss proxy; estimated.", swatch: "#B23A2E", count: 12, estimated: true, advanced: false },
  { id: "corridor",    group: "Analysis",    label: "Congested power routes",    tip: "Where the power that needs to move between regions gets close to what the lines can carry.", swatch: "#2E9E8B", count: 7, estimated: false, advanced: false },
  { id: "ntdc500",     group: "Power lines", label: "Main grid lines",           tip: "500 kV, the highest-voltage national backbone · NTDC", swatch: "#B23A2E", count: 73,    estimated: false, advanced: false },
  { id: "ntdc220",     group: "Power lines", label: "High-voltage lines",        tip: "220 kV · NTDC", swatch: "#C47E25", count: 115,   estimated: false, advanced: false },
  { id: "132",         group: "Power lines", label: "Regional lines",            tip: "132 kV · OpenStreetMap", swatch: "#5E7C8E", count: 1388,  estimated: false, advanced: false },
  { id: "66",          group: "Power lines", label: "Local lines",               tip: "66 kV · OpenStreetMap", swatch: "#6F8F6A", count: 123,   estimated: false, advanced: false },
  { id: "ntdcPlanned", group: "Power lines", label: "Planned & under construction", tip: "New lines being built or proposed, incl. 765 kV · NTDC", swatch: "#8A4FA8", count: 70, estimated: false, advanced: false },
  { id: "osmhv",       group: "Power lines", label: "Other mapped lines",        tip: "500/220 kV from OpenStreetMap (older/overlapping records)", swatch: "#B6AE9C", count: 522,   estimated: false, advanced: true  },
  { id: "unknown",     group: "Power lines", label: "Unlabelled lines",          tip: "Voltage not tagged in the source · OpenStreetMap", swatch: "#B6AE9C", count: 1891,  estimated: false, advanced: true  },
  { id: "stations",    group: "Stations",    label: "Demand stations",           tip: "Grid stations serving measured or modelled demand, sized by peak MW (MTLF spatial layer). Sub-10 MW stations reveal on zoom-in.", swatch: "#4A7AA5", count: 1658, estimated: true, advanced: false },
  { id: "subs",        group: "Stations",    label: "Substations",               tip: "Grid stations where voltage is stepped up/down · NTDC (named)", swatch: "#46586A", count: 128,   estimated: false, advanced: false },
  { id: "mv",          group: "Estimated",   label: "Estimated local wiring",    tip: "Rough guess of small local lines from satellite + population data (gridfinder). Visual only, never used in any calculation.", swatch: "#A082D2", count: 78086, estimated: true,  advanced: false },
];

// Tools wired to the engine. line stays disabled - the engine cannot model
// line additions (no AC power-flow).
/* THE COLOUR IS THE MAP'S, NOT A DECORATION.
   Each tool is tinted with the colour that thing already has on the map: solar
   plants are #E8A13C there, wind #2E9E8B, demand stations #4A7AA5. So picking
   "Solar farm" tells you what to look for once the run comes back, and the
   toolkit doubles as a legend. Battery has no map colour of its own (nothing
   stores anything today), so it borrows the violet the planned-lines layer
   uses; closing a plant takes the red that already means "short" everywhere
   else on this page. */
const SCENARIO_TOOLS = [
  {
    id: "solar",
    short: "Solar farm",
    label: "Add a solar farm",
    desc: "Put new capacity anywhere and see what it displaces.",
    icon: Sun,
    color: "#E8A13C",
  },
  {
    id: "wind",
    short: "Wind farm",
    label: "Add a wind farm",
    desc: "Same, on a wind profile rather than a solar one.",
    icon: Wind,
    color: "#2E9E8B",
  },
  {
    id: "worst",
    short: "Worst-case year",
    label: "Run a worst-case climate year",
    desc: "Two moments: June drought and heat, August floods.",
    icon: CloudLightning,
    color: "#7A3B52",
  },
  {
    id: "drought",
    short: "Drought",
    label: "Run a drought year",
    desc: "Hydro falls to its worst recorded June (2022).",
    icon: CloudOff,
    color: "#8A6F4D",
  },
  {
    id: "flood",
    short: "2022 floods",
    label: "Repeat the 2022 floods",
    desc: "Stations, plants and corridors go under; the damage goes on the map.",
    icon: Waves,
    color: "#3E7FA8",
  },
  {
    id: "heatwave",
    short: "Heatwave",
    label: "Run a heatwave",
    desc: "Heat raises demand and derates gas, solar and lines.",
    icon: ThermometerSun,
    color: "#C94F2E",
  },
  {
    id: "losses",
    short: "Cut losses",
    label: "Cut losses to NEPRA target",
    desc: "Bring DISCO losses down to the allowed level and shrink the evening peak.",
    icon: Banknote,
    color: "#3F7D5A",
  },
  {
    id: "battery",
    short: "Battery",
    label: "Add battery storage",
    desc: "Move surplus out of the afternoon and into the evening.",
    icon: BatteryCharging,
    color: "#8A4FA8",
  },
  {
    id: "retire",
    short: "Close a plant",
    label: "Close a power plant",
    desc: "Take one offline and find out what picks up the slack.",
    icon: PowerOff,
    color: "#B23A2E",
  },
  {
    id: "demand",
    short: "More demand",
    label: "Add electricity demand",
    desc: "Push load up and see where the network starts to strain.",
    icon: TrendingUp,
    color: "#4A7AA5",
  },
] as const;

/* Each figure carries its own basis line, so the two kinds of claim stay
   distinguishable without needing a special layout to say so. The first three
   are counts of what is in the model - either right or wrong. The fourth is a
   result: how the forecaster did on months it never saw. "2.85%" means nothing
   without that, which is why the basis sits under it rather than in a tooltip. */
const STATS = [
  {
    value: "48,316",
    unit: "MW",
    label: "Total power capacity",
    basis: "Measured",
    tip: "Combined maximum output of every plant in the model.",
  },
  {
    value: "99.5",
    unit: "%",
    label: "Main grid mapped",
    basis: "Measured",
    tip: "Share of the national high-voltage backbone captured in the model (NTDC GIS).",
  },
  {
    value: "3,887",
    unit: "",
    label: "Connection points",
    basis: "Measured",
    tip: "Substations / network buses represented in the model.",
  },
  {
    value: "2.85",
    unit: "%",
    label: "Demand-forecast error",
    // Short enough to sit on one line in a four-across row. The months are in
    // the tooltip, which is where the rest of the caveat already lives.
    basis: "Held-out test",
    tip: "Average error of the demand forecaster on three months it never trained on (Sep–Nov 2024, recomputed). On the 50 highest-demand hours it is 1.31%.",
  },
];

/* ── component ───────────────────────────────────────────────────────────── */

export function ExploreConsole() {
  const [selected, setSelected] = useState<Selection>(null);
  // Map mode: "grid" = the network view; "demand" = district demand
  // choropleth. Switching modes swaps the map rather than stacking layers.
  const [view, setView] = useState<"grid" | "demand" | "forecast" | "site">("grid");
  // deep link: /explore?view=demand|forecast|site (read once on mount; keeps
  // SSR happy without useSearchParams suspense plumbing)
  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get("view");
    if (v === "demand" || v === "forecast" || v === "site") setView(v);
  }, []);
  const [layers, setLayers]   = useState<Record<string, boolean>>({
    plants: true, provinces: true, corridor: true, ntdc500: true,
    ntdc220: true, ntdcPlanned: true, subs: true, stations: true,
    "132": true, "66": true, osmhv: true, unknown: true, mv: true,
    flood2022: false, climaterisk: false, discolosses: false,
  });

  // Scenario state
  const [activeTool, setActiveTool]   = useState<ToolId | null>(null);
  // Which chip the pointer/keyboard is on, so the explainer line below the
  // chips can describe it without committing to it.
  const [hintTool, setHintTool]       = useState<string | null>(null);
  const [loading, setLoading]         = useState(false);
  const [result, setResult]           = useState<ScenarioResponse | null>(null);
  /* The plan: changes waiting to be run together. They are applied
     cumulatively to one grid state and solved once, so what comes back is
     the combined answer - not several separate runs added up. */
  const [plan, setPlan] = useState<{ id: number; action: Action; sentence: string }[]>([]);
  const [planScenario, setPlanScenario] = useState<Scenario>("peak");
  const [lastRunActions, setLastRunActions] = useState<Action[] | null>(null);
  /* The worst-case year runs as TWO solves - June (drought + heat at the
     11pm peak) and August (floods at the measured monsoon binding hour) -
     because stacking all three at the June peak is a season that never
     happens and hides the flood impact. */
  const [worstPair, setWorstPair] =
    useState<{ june: ScenarioResponse; august: ScenarioResponse } | null>(null);
  const [planTempC, setPlanTempC] = useState<number | null>(null);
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

  // Province shading follows the same live-vs-baseline switch as corridors -
  // both come from the same engine result / static entry.
  const liveZones: ZoneBalance[] | null =
    (corridorUseLive && result?.zones_after) || null;
  const staticZones: ZoneBalance[] | null =
    corridorStatic?.entries?.[corridorScenario]?.baseline?.zones ?? null;
  const zoneData = liveZones ?? staticZones;

  /* Damage overlay for the map. While a flood, drought or heatwave result
     is showing, the map shows damage, never surplus: districts colour red
     by MW lost (cut off plus still short, derived allocation) and a flood
     puts the 2022 water, the flooded stations and the knocked-out plants
     on the map. Cleared with the result. The worst-case pair maps the
     August flood moment, with each district's June shortfall kept where
     it is the worse of the two. */
  const balanceBase = useBalanceBase();
  const floodCutByDistrict = useFloodCut();
  const discoLosses = useDiscoLosses();
  /* How cuts are shared across DISCOs: drives the result panel's DISCO
     and district allocations AND the map's damage districts, so both
     always tell the same story. */
  const [shedMode, setShedMode] = useState<ShedMode>("loss_based");
  const damageRes: ScenarioResponse | null =
    result && hasDamage(result.actions)
      ? result
      : !result && worstPair
      ? worstPair.august
      : null;
  let damage: DamageOverlay | null = null;
  if (damageRes) {
    const fl = (damageRes.actions ?? []).find((a) => a.type === "FLOOD_2022");
    const loss: Record<string, number> = {};
    if (balanceBase) {
      for (const d of districtAlloc(
        balanceBase,
        discoUnservedFrom(balanceBase, damageRes.provinces_after,
                          discoLosses, shedMode)))
        if (d.mw > 0.5) loss[d.name] = (loss[d.name] ?? 0) + d.mw;
      if (!result && worstPair) {
        for (const d of districtAlloc(
          balanceBase,
          discoUnservedFrom(balanceBase, worstPair.june.provinces_after,
                            discoLosses, shedMode)))
          if (d.mw > 0.5)
            loss[d.name] = Math.max(loss[d.name] ?? 0, d.mw);
      }
    }
    const floodMw = fl?.exposed_mw ?? 0;
    if (fl && floodMw > 0 && floodCutByDistrict) {
      const sum = Object.values(floodCutByDistrict).reduce((a, b) => a + b, 0);
      for (const [n, mw] of Object.entries(floodCutByDistrict)) {
        const scaled = sum > 0 ? (mw * floodMw) / sum : mw;
        if (scaled > 0.5) loss[n] = (loss[n] ?? 0) + scaled;
      }
    }
    damage = {
      flood: !!fl,
      districtLossMw: Object.fromEntries(
        Object.entries(loss).map(([k, v]) => [k, Math.round(v * 10) / 10])),
      maxLossMw: Math.max(1, ...Object.values(loss)),
      floodSubs: fl?.stations_flooded_names ?? [],
      floodDemandStations: fl?.demand_stations_flooded ?? [],
      outPlants: (fl?.plants_affected ?? []).map((p) => ({
        name: p.name, fuel: p.fuel, capacity_mw: p.capacity_mw,
        lat: p.lat, lon: p.lon, impact: p.impact,
      })),
    };
  }

  const toggle = (id: string) =>
    setLayers((prev) => ({ ...prev, [id]: !prev[id] }));

  function handleToolClick(id: ToolId) {
    // Toggle off if already selected
    setActiveTool((prev) => (prev === id ? null : id));
    setResult(null);
    setScenarioError(null);
  }

  /** The tool forms hand their change here instead of running it. The
      worst-case tool stages several at once. */
  function addToPlan(req: ScenarioRequest) {
    const staged = req.actions ?? (req.action ? [req.action] : []);
    if (staged.length === 0) return;
    setPlan((prev) => {
      const room = MAX_PLAN - prev.length;
      return [
        ...prev,
        ...staged.slice(0, Math.max(0, room)).map((action) => ({
          id: Date.now() + Math.random(),
          action,
          sentence: planSentence(action),
        })),
      ];
    });
    // the scenario and temperature belong to the run, not to one change:
    // the last one chosen wins, and the plan list says which
    setPlanScenario(req.scenario);
    setPlanTempC(req.temperature_c ?? null);
    setActiveTool(null);
    setScenarioError(null);
  }

  function removeFromPlan(id: number) {
    setPlan((prev) => prev.filter((p) => p.id !== id));
  }

  async function runWorstYear() {
    setLoading(true);
    setResult(null);
    setWorstPair(null);
    setScenarioError(null);
    try {
      const june = await postScenario({
        actions: WORST_JUNE, scenario: "peak", temperature_c: null,
      });
      const august = await postScenario({
        actions: WORST_AUGUST, scenario: "august_peak", temperature_c: null,
      });
      setWorstPair({ june, august });
      setCorridorUseLive(false);
      setActiveTool(null);
    } catch (err) {
      setScenarioError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  async function runPlan() {
    if (plan.length === 0) return;
    await handleScenarioSubmit({
      actions: plan.map((p) => p.action),
      scenario: planScenario,
      temperature_c: planTempC,
    });
  }

  async function handleScenarioSubmit(req: ScenarioRequest) {
    setLoading(true);
    setResult(null);
    setScenarioError(null);
    setWorstPair(null);
    try {
      const res = await postScenario(req);
      setLastRunActions(req.actions ?? (req.action ? [req.action] : []));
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
    setWorstPair(null);
    setScenarioError(null);
    setShownRunId(null);
  }

  /** Reset - back to baseline: no scenario result, no active tool; the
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
      <span className="text-[11px] tabular-nums text-faint">{l.count.toLocaleString("en-PK")}</span>
    </li>
  );

  return (
    <>
    {/* overflow-x-clip, not -hidden: clip does not create a scroll container,
        so sticky descendants keep working. It stops the decorative InfoTip
        bubbles (absolutely positioned, laid out even when transparent) from
        widening the document on a phone. */}
    {/* accent-neutral: steel accent text in dark, so the console's chrome does
        not compete with the map's own warm palette. See globals.css. */}
    <div className="accent-neutral mx-auto w-full max-w-[1760px] overflow-x-clip px-4 py-6 sm:px-6 lg:px-8">
      {/* ── Page heading ────────────────────────────────────────────────
          Deliberately NOT a card. This was a bg-ink slab with a border, a
          contour texture and an orange radial glow on it - which in light mode
          read as a banner and in dark mode as a barely-visible rectangle with a
          glow, since bg-ink is fixed in both themes. Plain content on the page
          background has nothing to look bolted-on.

          The copy says what you can DO here. "Interactive map / Grid explorer"
          named the page rather than the job.

          Still short on phones: every pixel here pushes the map down, and the
          map is what the page is for. */}
      {/* Two columns from `lg` up. The right one used to sit under the map as a
          full-width strip, which left this whole band empty and made the model's
          credentials read as a footnote. Beside the title they read as what they
          are: what you are about to look at, and how well it is known. */}
      <header className="mb-4 flex flex-col gap-4 sm:mb-6 lg:flex-row lg:items-stretch lg:justify-between lg:gap-8">
        <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-fg sm:text-[2rem] sm:leading-[1.15]">
          Grid Explorer
        </h1>
        {/* The colour here is the MAP's fuel palette, not a UI accent: the three
            words that name a thing you can see on the map are painted the same
            colour that thing is drawn in. That is the only kind of colour this
            page can afford - see the accent-neutral note above. */}
        {/* NOT `sm:text-base`. There is a `base` COLOUR token as well as the
            font-size utility of the same name, and a responsive variant is
            emitted after the plain utilities, so `sm:text-base` wins the
            cascade and silently paints the text `--base` - invisible against
            the page. Explicit size instead. */}
        <p className="mt-2 max-w-md text-sm leading-relaxed text-muted sm:text-[0.9375rem]">
          Pakistan&apos;s power grid on one map. Add{" "}
          <span className="font-semibold" style={{ color: "#E8A13C" }}>solar</span>,{" "}
          <span className="font-semibold" style={{ color: "#2E9E8B" }}>wind</span> or{" "}
          <span className="font-semibold" style={{ color: "#8A4FA8" }}>storage</span>, or{" "}
          <span className="font-semibold" style={{ color: "#B23A2E" }}>close a plant</span>, and see
          what it does to supply.
        </p>
        <p className="mt-2 max-w-md text-xs leading-relaxed text-faint">
            Plants and transmission lines from NTDC, used with permission. Everything else is open
            data.
          </p>
        </div>

        {/* Hairlines come from a 1px GRID GAP showing the container colour
            through, not from per-cell borders. Borders were the bug: the rules
            between the first three ran only as tall as their row while the one
            before the fourth ran the full height, so some figures looked fully
            divided and others half. A gap cannot do that - every cell is the
            same box, and it stays uniform when the grid rewraps. */}
        <div className="overflow-hidden rounded-md border border-line bg-line lg:min-w-0 lg:flex-1">
          <dl className="grid h-full grid-cols-2 gap-px lg:grid-cols-4">
            {STATS.map((k) => (
              <div key={k.label} className="flex flex-col justify-center bg-panel px-4 py-3">
                <dd className="flex items-baseline gap-1">
                  <span className="num text-2xl font-bold text-fg sm:text-3xl">{k.value}</span>
                  {k.unit && <span className="text-sm font-semibold text-muted">{k.unit}</span>}
                </dd>
                <dt className="mt-1 flex items-center gap-1 text-[0.8125rem] text-muted">
                  {k.label}
                  <InfoTip text={k.tip} />
                </dt>
                <p className="mt-0.5 text-[10px] uppercase tracking-wider text-faint">{k.basis}</p>
              </div>
            ))}
          </dl>
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[300px_1fr] lg:gap-6 xl:grid-cols-[320px_1fr]">
        {/* ── Left: scenario toolkit (flagship - keep above the fold), then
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
                    title="Undo: back to the normal grid"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {/* Chips, not rows or boxes. A vertical list with a sentence under
                every item put five descriptions on screen at once, which is a
                wall of grey text for something you read one line of. These sit
                on one or two lines, carry the tool's map colour, and the
                explainer underneath belongs to whichever chip you are pointing
                at - so you get the same information, one line at a time. */}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {SCENARIO_TOOLS.map((t) => {
                const isActive = activeTool === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleToolClick(t.id as ToolId)}
                    onMouseEnter={() => setHintTool(t.id)}
                    onMouseLeave={() => setHintTool(null)}
                    onFocus={() => setHintTool(t.id)}
                    onBlur={() => setHintTool(null)}
                    aria-pressed={isActive}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-[3px] border px-2 py-1.5 text-[11px] font-semibold transition-colors"
                    style={
                      isActive
                        ? {
                            borderColor: t.color,
                            backgroundColor: `${t.color}22`,
                            color: "rgb(var(--fg))",
                          }
                        : {
                            borderColor: "rgb(var(--line))",
                            color: "rgb(var(--muted))",
                          }
                    }
                  >
                    <t.icon className="h-3.5 w-3.5" strokeWidth={2} style={{ color: t.color }} />
                    {t.short}
                  </button>
                );
              })}
            </div>

            {/* One line, and it changes with the pointer. Reserves its own
                height so the chips never jump when the text swaps. */}
            <p className="mt-2 min-h-[2.25rem] text-[11px] leading-snug text-faint">
              {(() => {
                const t = SCENARIO_TOOLS.find((x) => x.id === (hintTool ?? activeTool));
                return t ? t.desc : "Pick one. Nothing here changes the real grid.";
              })()}
            </p>

            {/* Inline form - appears when a tool is active */}
            {activeTool && (
              <ScenarioForm
                tool={activeTool}
                color={SCENARIO_TOOLS.find((t) => t.id === activeTool)?.color ?? "#4A7AA5"}
                onSubmit={addToPlan}
                onRunWorstYear={runWorstYear}
                loading={loading}
              />
            )}

            {/* The plan: stack changes, then run them together. */}
            {plan.length > 0 && (
              <div className="mt-4 rounded-md border border-line bg-elevated/40 p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-xs font-semibold text-fg">
                    Your plan · {plan.length} change{plan.length > 1 ? "s" : ""}
                  </p>
                  <button
                    onClick={() => setPlan([])}
                    className="text-[11px] font-medium text-muted hover:text-fg"
                  >
                    Clear all
                  </button>
                </div>
                <ol className="mt-2 space-y-1">
                  {plan.map((p, i) => (
                    <li
                      key={p.id}
                      className="flex items-start justify-between gap-2 rounded bg-panel/60 px-2 py-1.5 text-[11px]"
                    >
                      <span className="text-fg">
                        <span className="text-faint">{i + 1}. </span>
                        {p.sentence}
                      </span>
                      <button
                        onClick={() => removeFromPlan(p.id)}
                        aria-label={`Remove change ${i + 1}`}
                        className="shrink-0 rounded p-0.5 text-faint hover:text-danger"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </li>
                  ))}
                </ol>
                <button
                  onClick={runPlan}
                  disabled={loading}
                  className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5
                             rounded-[3px] bg-fg px-3 py-2 text-xs font-semibold text-panel
                             transition-opacity hover:opacity-90 disabled:cursor-not-allowed
                             disabled:opacity-60"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Running…
                    </>
                  ) : (
                    `Run ${plan.length === 1 ? "this change" : "all " + plan.length + " together"}`
                  )}
                </button>
                <p className="mt-1.5 text-[10px] leading-snug text-faint">
                  Applied in order to one grid and solved once, so changes that
                  affect each other are accounted for.
                  {plan.length >= MAX_PLAN && " Ten is the limit for one run."}
                </p>
              </div>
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
                  <p className="text-[11px] leading-snug text-muted">
                    {describeAction(result.action_desc).sentence}
                  </p>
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

          {/* Map key - collapsed by default (layer toggles above already show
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
                  Estimated local wiring is a rough guess from satellite + population data,
                  not real records. Shown for context only; it never feeds into any
                  calculation.
                </p>
              )}
            </details>
          </section>

        </aside>

        {/* ── Center: map + KPIs + results ────────────────────────────── */}
        {/* On a phone the map comes first. Otherwise you scroll two screens of
            controls before the thing you came for appears. */}
        <section className="order-first flex flex-col gap-4 lg:order-none">
          {/* Map */}
          {/* On a phone the card is sized to what is left of the screen, so the
              slider and sheets pinned to its bottom edge stay above the fold.
              dvh so the iOS URL bar collapsing does not cut them off. */}
          <div className="panel relative h-[calc(100dvh-14rem)] min-h-[440px] overflow-hidden sm:h-[560px] lg:h-[660px] xl:h-[720px]">
            {view === "grid" ? (
              <GridMap
                layers={layers}
                onSelect={setSelected}
                corridors={corridorData}
                zones={zoneData}
                damage={damage}
              />
            ) : view === "demand" ? (
              <DemandMap />
            ) : view === "forecast" ? (
              <ForecastView />
            ) : (
              <SitingView />
            )}

            {/* view switcher */}
            <div className="absolute left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-full border border-line bg-panel/85 p-0.5 backdrop-blur-sm">
              {(["grid", "demand", "forecast", "site"] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => {
                    setView(v);
                    if (v !== "grid") setSelected(null);
                  }}
                  aria-pressed={view === v}
                  className={`rounded-full px-2.5 py-1.5 text-[11px] font-semibold transition-colors sm:px-3 sm:py-1 ${
                    view === v
                      ? "bg-amber/15 text-amber"
                      : "text-muted hover:text-fg"
                  }`}
                >
                  {v === "grid"
                    ? "Grid"
                    : v === "demand"
                    ? "Demand"
                    : v === "forecast"
                    ? "Forecast"
                    : "Where to build"}
                </button>
              ))}
            </div>
            {/* Clean hairline edge on the map - no tinted vignette. */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-[6] rounded-md ring-1 ring-inset ring-line"
            />
            {/* The decorative coordinate readout that used to sit here is gone:
                the grid view now puts a plant/station search in this corner,
                which is worth more than scenery. */}

            {/* Floating asset inspector - on demand only: appears when an
                asset is clicked, ✕ or Esc closes it. Slim card over the map
                (the old permanent right column is gone; map keeps the space). */}
            {selected && (
              <div className="absolute right-3 top-3 z-20 max-h-[calc(100%-1.5rem)] w-[min(300px,calc(100%-1.5rem))] overflow-y-auto rounded-md border border-line bg-panel/95 p-4 shadow-panel backdrop-blur-sm">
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

          {/* Worst-case year: the two-moment card */}
          {worstPair && (
            <div className="panel p-5">
              <WorstYearCard
                pair={worstPair}
                juneActions={WORST_JUNE}
                onClear={clearResults}
              />
            </div>
          )}

          {/* Scenario results - appears below KPI bar after a run */}
          {!worstPair && (result || scenarioError) && (
            <div className="panel p-5">
              <ScenarioResults
                result={result}
                error={scenarioError}
                onClear={clearResults}
                lastActions={lastRunActions}
                shedMode={shedMode}
                onShedMode={setShedMode}
              />
            </div>
          )}
        </section>

      </div>
    </div>

      <PageCaveat prominent>
        Substations and main lines come from official grid data; the lighter
        background lines are from open maps and can be patchy in places. The
        estimated local wiring layer is visual context only.
      </PageCaveat>
    </>
  );
}

/** Inspector content for a selected map asset - all fields + the
    "Data & sources" expander, unchanged; now hosted in the on-demand
    floating card instead of a permanent column. */
/* Per-plant CO2 factors, from the same static data directory as the map
   itself (derived: IPCC 2006 fuel factors at SIR-2025 plant efficiencies,
   data/scripts/build_plant_ef_json.py). Fetched once, cached for the tab. */
let _efCache: Record<string, { ef: number; tier: string | null; basis: string }> | null = null;
let _efPromise: Promise<typeof _efCache> | null = null;
function useEmissionFactors() {
  const [efs, setEfs] = useState<typeof _efCache>(_efCache);
  useEffect(() => {
    if (_efCache) return;
    _efPromise ??= fetch("/data/plant_emission_factors.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (_efCache = j))
      .catch(() => null);
    _efPromise.then((j) => setEfs(j));
  }, []);
  return efs;
}

function InspectorBody({ selected }: { selected: NonNullable<Selection> }) {
  const efs = useEmissionFactors();
  const ef = selected.kind === "plant" && selected.name ? efs?.[selected.name] : undefined;
  return (
    <>
            {selected.kind === "plant" && (
              <div className="mt-4">
                <p className="font-display text-lg font-semibold leading-tight text-fg">
                  {featureName(selected.name)}
                </p>
                <span className="pill mt-2 capitalize">{selected.fuel}</span>
                <dl className="mt-4 space-y-2 text-sm">
                  <Row k="Type" v="Power plant" />
                  <Row k="Runs on" v={selected.fuel} className="capitalize" />
                  <Row
                    k="Max output"
                    v={selected.capacity_mw == null ? "unknown" : `${selected.capacity_mw.toLocaleString("en-PK")} MW`}
                    num
                  />
                  <Row k="Location" v={`${selected.lat.toFixed(3)}, ${selected.lon.toFixed(3)}`} num />
                  {ef && (
                    <Row
                      k={"CO\u2082 per unit"}
                      v={
                        ef.ef > 0
                          ? `${ef.ef.toFixed(2)} tonnes per MWh`
                          : ef.basis.startsWith("biogenic")
                          ? "0 (biogenic, outside the fossil total)"
                          : "0 (no combustion)"
                      }
                      num
                    />
                  )}
                </dl>
                {ef && ef.ef > 0 && (
                  <p className="mt-2 text-[10px] leading-snug text-faint">
                    {ef.basis.startsWith("SIR")
                      ? "From this plant's own heat rate in NEPRA's State of Industry Report 2025, with IPCC 2006 fuel factors."
                      : "Estimated from a typical efficiency for this plant class, with IPCC 2006 fuel factors."}
                  </p>
                )}
              </div>
            )}

            {selected.kind === "line" && (
              <div className="mt-4">
                <p className="font-display text-lg font-semibold leading-tight text-fg">
                  {featureName(selected.name) || "Power line"}
                </p>
                {selected.status && selected.status !== "existing" && (
                  <span className="pill mt-2 capitalize">{selected.status}</span>
                )}
                {selected.elecStatus?.startsWith("geographic only") && (
                  <span className="pill mt-2">map line only, not linked to the grid model</span>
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
                      v={`${selected.rateTotalMva.toLocaleString("en-PK")} MVA${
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
                    <Row k="Model link" v={`${selected.fromName} ↔ ${selected.toName}`} />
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
                      v={`${Math.round(selected.availMw).toLocaleString("en-PK")} MW`}
                      num
                    />
                  )}
                  {selected.demandMw != null && (
                    <Row
                      k="Demand"
                      v={`${Math.round(selected.demandMw).toLocaleString("en-PK")} MW`}
                      num
                    />
                  )}
                  {selected.balanceMw != null && (
                    <Row
                      k="Local surplus / shortfall"
                      v={`${Math.round(selected.balanceMw).toLocaleString("en-PK")} MW`}
                      num
                    />
                  )}
                  {selected.transferMw != null && (
                    <Row
                      k="Imported / exported"
                      v={`${selected.transferMw >= 0 ? "+" : ""}${Math.round(
                        selected.transferMw
                      ).toLocaleString("en-PK")} MW ${
                        selected.transferMw >= 0 ? "imported" : "exported"
                      }`}
                      num
                    />
                  )}
                  {selected.deliveredMw != null && (
                    <Row
                      k="Final balance"
                      v={`${Math.round(selected.deliveredMw).toLocaleString("en-PK")} MW`}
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
                    v="National total measured (NPCC); provincial split from PTGM population weights"
                  />
                  <Row
                    k="Transfer model"
                    v="Proportional zonal pool; ICT folded into Punjab."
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
                      v={`${Math.round(selected.requiredMw).toLocaleString("en-PK")} MW`}
                      num
                    />
                  )}
                  {selected.capacityMva != null && (
                    <Row
                      k="Line capacity"
                      v={`${Math.round(selected.capacityMva).toLocaleString("en-PK")} ${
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
                    energy-balance adequacy - not stability / power flow. */}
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
                        ? "CRITICAL: demand strands"
                        : "Absorbed: the rest of the grid covers it"}
                    </span>
                    <dl className="mt-2 space-y-1.5 text-sm">
                      {selected.n1BaseFlowMw != null && (
                        <Row
                          k="Flow before loss"
                          v={`${Math.round(selected.n1BaseFlowMw).toLocaleString("en-PK")} MW`}
                          num
                        />
                      )}
                      {selected.n1Status === "critical" &&
                        selected.n1StrandedTotalMw != null && (
                          <Row
                            k="Demand stranded"
                            v={`${Math.round(selected.n1StrandedTotalMw).toLocaleString("en-PK")} MW${
                              selected.n1StrandedByZone
                                ? " (" +
                                  Object.entries(selected.n1StrandedByZone)
                                    .map(
                                      ([z, v]) =>
                                        `${z} ${Math.round(v).toLocaleString("en-PK")}`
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
                        v="Max-flow deliverability on the reduced corridor graph with pool-rule rationing."
                      />
                    </dl>
                  </div>
                )}
                <Sources>
                  <Row k="Map source" v={selected.geometrySource} />
                  <Row k="Capacity source" v="Rated capacity from PSS/E (measured)" />
                  <Row
                    k="Method"
                    v="Required inter-provincial transfer, routed capacity-proportionally."
                  />
                </Sources>
              </div>
            )}

            {selected.kind === "substation" && (
              <div className="mt-4">
                <p className="font-display text-lg font-semibold leading-tight text-fg">
                  {featureName(selected.name)}
                </p>
                <span className="pill mt-2 capitalize">{selected.status}</span>
                {selected.elecStatus?.startsWith("geographic only") && (
                  <span className="pill mt-2">map location only, not linked to the grid model</span>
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
                      v={`${selected.transformerMva.toLocaleString("en-PK")} MVA in use${
                        selected.transformerMvaInstalled &&
                        selected.transformerMvaInstalled !== selected.transformerMva
                          ? ` (${selected.transformerMvaInstalled.toLocaleString("en-PK")} installed)`
                          : ""
                      }`}
                      num
                    />
                  )}
                  {selected.genMwInstalled != null && (
                    <Row
                      k="On-site generation"
                      v={`${(selected.genMw ?? 0).toLocaleString("en-PK")} MW in use${
                        selected.genMwInstalled !== selected.genMw
                          ? ` (${selected.genMwInstalled.toLocaleString("en-PK")} installed)`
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

/** Collapsible "Data & sources" - keeps the technical provenance available but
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
