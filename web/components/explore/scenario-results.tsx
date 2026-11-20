"use client";

import { useEffect, useState } from "react";
import { featureName } from "@/lib/i18n/feature-names";
import { X, AlertTriangle, ChevronRight } from "lucide-react";
import type {
  Action, BatteryBlock, DiscoLossesFile, EmissionsBlock,
  LoadSheddingBlock, ScenarioResponse, ProvinceRow,
} from "@/lib/api";
import { postScenario } from "@/lib/api";

// ── Number formatting ─────────────────────────────────────────────────────────

function fmt(n: number | null | undefined, opts?: { sign?: boolean; decimals?: number }): string {
  if (n == null) return "-";
  const d = opts?.decimals ?? 0;
  const abs = Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
  if (opts?.sign) return (n >= 0 ? "+" : "−") + abs;
  return n < 0 ? "−" + abs : abs;
}

/* ── Colour rule for this whole panel ────────────────────────────────────
   Red/amber marks a shortfall that still exists. Green marks an improvement
   and nothing else - never a remaining amount. A surplus is not an
   improvement, so it reads neutral rather than green; otherwise a province
   that is merely fine looks like a province that just got better. */

/** A balance: negative is a live deficit, positive is simply not a deficit. */
function balClass(n: number | null | undefined): string {
  if (n == null) return "text-muted";
  return n < -0.5 ? "text-danger" : "text-fg";
}

/** A change, signed so that positive = improvement. */
function deltaClass(n: number | null | undefined): string {
  if (n == null) return "text-muted";
  if (n > 0.5)  return "text-ok font-semibold";
  if (n < -0.5) return "text-danger font-semibold";
  return "text-faint";
}

/** An amount of shortfall left on the table. */
function shortfallClass(mw: number): string {
  return mw > 0.5 ? "text-danger" : "text-faint";
}

/* Damage vs intervention. Floods, drought and heatwaves are damage: nothing
   they cause is an improvement, so their runs never show green anywhere in
   this panel. A falling number in a damage run is loss moving around (flooded
   homes stop counting as unserved), so it reads neutral, and a rising one
   reads red. Green stays reserved for interventions that close a real gap. */
const DAMAGE_TYPES = new Set(["FLOOD_2022", "DROUGHT", "HEATWAVE"]);

export function hasDamage(actions: { type: string }[] | null | undefined): boolean {
  return (actions ?? []).some((a) => DAMAGE_TYPES.has(a.type));
}

/** deltaClass for damage runs: never green. */
function deltaDamageClass(n: number | null | undefined): string {
  if (n == null) return "text-muted";
  if (n < -0.5) return "text-danger font-semibold";
  if (n > 0.5)  return "text-fg";
  return "text-faint";
}

/* The "System balance" KPI strip that used to live here has gone. It showed
   the same result as the headline in the opposite sign convention (−1,673 →
   −1,555, +118) which invited the reader to work out whether two numbers
   were the same fact twice. Shortfall framing is now the only framing:
   a positive number of MW that people go without, which falls when things
   improve. */

// ── Province table ────────────────────────────────────────────────────────────

const TH = "px-2 py-1.5 text-left text-[10px] font-semibold uppercase tracking-wider text-faint whitespace-nowrap";
const TD = "px-2 py-1.5 text-xs tabular-nums whitespace-nowrap";

function ProvinceTable({
  before,
  after,
  damage,
}: {
  before: ProvinceRow[];
  after:  ProvinceRow[];
  damage?: boolean;
}) {
  const beforeMap = Object.fromEntries(before.map((r) => [r.province, r]));
  const dCls = damage ? deltaDamageClass : deltaClass;

  return (
    <div className="overflow-x-auto rounded-md border border-line">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-line bg-elevated/60">
          <tr>
            <th className={TH}>Province</th>
            <th className={TH + " text-right"}>Avail MW</th>
            <th className={TH + " text-right"}>Demand MW</th>
            <th className={TH + " text-right"}>Local before</th>
            <th className={TH + " text-right"}>Local after</th>
            <th className={TH + " text-right"}>Δ local</th>
            <th className={TH + " text-right"}>Transfer MW</th>
            <th className={TH + " text-right"}>Deliv before</th>
            <th className={TH + " text-right"}>Deliv after</th>
            <th className={TH + " text-right"}>Δ deliv</th>
            <th className={TH}>Status</th>
          </tr>
        </thead>
        <tbody>
          {after.map((a) => {
            const b = beforeMap[a.province];
            const isSystem = a.province === "SYSTEM";
            const trCls = isSystem
              ? "border-t-2 border-line bg-elevated/40 font-semibold"
              : "border-t border-line/50 hover:bg-elevated/30";

            const dLocal = b ? a.balance_mw - b.balance_mw : null;
            const dDeliv = b
              ? a.delivered_balance_mw - b.delivered_balance_mw
              : null;

            return (
              <tr key={a.province} className={trCls}>
                <td className="px-2 py-1.5 text-xs font-medium text-fg whitespace-nowrap">
                  {a.province}
                </td>
                <td className={TD + " text-right text-muted"}>
                  {fmt(a.avail_mw)}
                </td>
                <td className={TD + " text-right text-muted"}>
                  {fmt(a.demand_mw)}
                </td>
                <td className={TD + " text-right " + balClass(b?.balance_mw)}>
                  {fmt(b?.balance_mw, { sign: true })}
                </td>
                <td className={TD + " text-right " + balClass(a.balance_mw)}>
                  {fmt(a.balance_mw, { sign: true })}
                </td>
                <td className={TD + " text-right " + dCls(dLocal)}>
                  {fmt(dLocal, { sign: true })}
                </td>
                <td className={TD + " text-right text-muted"}>
                  {isSystem ? "-" : fmt(a.transfer_mw, { sign: true })}
                </td>
                <td className={TD + " text-right " + balClass(b?.delivered_balance_mw)}>
                  {fmt(b?.delivered_balance_mw, { sign: true })}
                </td>
                <td className={TD + " text-right " + balClass(a.delivered_balance_mw)}>
                  {fmt(a.delivered_balance_mw, { sign: true })}
                </td>
                <td className={TD + " text-right " + dCls(dDeliv)}>
                  {fmt(dDeliv, { sign: true })}
                </td>
                <td className="px-2 py-1.5 whitespace-nowrap">
                  <span
                    className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                      a.status === "SURPLUS"
                        ? "bg-elevated text-muted"
                        : "bg-danger/10 text-danger"
                    }`}
                  >
                    {a.status}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ── Simple province table (the default, plain view) ──────────────────────────

function SimpleProvinceTable({
  before,
  after,
  damage,
}: {
  before: ProvinceRow[];
  after:  ProvinceRow[];
  damage?: boolean;
}) {
  const beforeMap = Object.fromEntries(before.map((r) => [r.province, r]));
  const dCls = damage ? deltaDamageClass : deltaClass;

  return (
    <div className="overflow-x-auto rounded-md border border-line">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-line bg-elevated/60">
          <tr>
            <th className={TH}>Province</th>
            <th className={TH + " text-right"}>Power available</th>
            <th className={TH + " text-right"}>Demand</th>
            <th className={TH + " text-right"}>Spare or short</th>
            <th className={TH + " text-right"}>After sharing</th>
            <th className={TH + " text-right"}>Change</th>
            <th className={TH}>Status</th>
          </tr>
        </thead>
        <tbody>
          {after.map((a) => {
            const b = beforeMap[a.province];
            const isSystem = a.province === "SYSTEM";
            const trCls = isSystem
              ? "border-t-2 border-line bg-elevated/40 font-semibold"
              : "border-t border-line/50 hover:bg-elevated/30";
            const dDeliv = b ? a.delivered_balance_mw - b.delivered_balance_mw : null;

            return (
              <tr key={a.province} className={trCls}>
                <td className="px-2 py-1.5 text-xs font-medium text-fg whitespace-nowrap">
                  {isSystem ? "Whole country" : a.province}
                </td>
                <td className={TD + " text-right text-muted"}>{fmt(a.avail_mw)}</td>
                <td className={TD + " text-right text-muted"}>{fmt(a.demand_mw)}</td>
                {/* what the province makes minus what it uses: available
                    less demand, which is what the two columns to the left
                    actually say */}
                <td className={TD + " text-right " + balClass(a.balance_mw)}>
                  {fmt(a.balance_mw, { sign: true })}
                </td>
                {/* after the transfer pool. A province with spare power
                    lands on 0 here because its surplus has been sent to the
                    provinces that are short. */}
                <td className={TD + " text-right " + balClass(a.delivered_balance_mw)}>
                  {fmt(a.delivered_balance_mw, { sign: true })}
                </td>
                <td className={TD + " text-right " + dCls(dDeliv)}>
                  {fmt(dDeliv, { sign: true })}
                </td>
                <td className="px-2 py-1.5 whitespace-nowrap">
                  <span
                    className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                      a.status === "SURPLUS"
                        ? "bg-elevated text-muted"
                        : "bg-danger/10 text-danger"
                    }`}
                  >
                    {a.status === "SURPLUS" ? "Enough" : "Short"}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ── The action, in a sentence ────────────────────────────────────────────
   The engine's action_desc is a machine string ("ADD_PLANT: ... | fuel=wind
   | nameplate=500 MW | lat=25.02, lon=68.065 → province=Sindh"). It is the
   authoritative record of what ran, so it is kept - but in the Assumptions
   expander, where somebody who wants coordinates can find them. The panel
   itself opens with what a reader would say out loud. */

export function describeAction(desc: string): {
  sentence: string;
  rows: [string, string][];
} {
  const rows: [string, string][] = [];
  const grab = (re: RegExp) => desc.match(re)?.[1]?.trim();
  const prov = grab(/province=([^|→]+)$/) ?? grab(/province=([^|]+)/);
  const place = grab(/near ([^|]+?)\s*\|/);
  const where =
    (place ? ` near ${place}` : "") + (prov ? `, in ${prov}` : "");

  if (desc.startsWith("DROUGHT")) {
    const yr = grab(/June-(\d+)/);
    const pct = grab(/\((\d+)% of normal\)/);
    const mw = grab(/-(\d+) MW/);
    return {
      sentence: `You ran a drought like ${yr}: dams produce ${Number(
        mw
      ).toLocaleString("en-PK")} MW less at this hour.`,
      rows: [
        ["Hydro level", `${pct}% of normal - June ${yr}, the worst recorded June (NEPRA FCA generation over SIR installed capacity)`],
        ["Lost at this hour", `${Number(mw).toLocaleString("en-PK")} MW of hydro`],
        ["Caveat", "The cut is uniform across the day; reservoir operators would shift remaining water toward the evening, so the peak loss shown is toward the pessimistic end."],
      ],
    };
  }
  if (desc.startsWith("FLOOD_2022")) {
    const n = grab(/FLOOD_2022: (\d+) stations/);
    const mw = grab(/demand -(\d+) MW/);
    const worst = grab(/\(([^)]+) worst\)/);
    const gen = grab(/generation -(\d+) MW/);
    const nOff = grab(/\((\d+) plants off/);
    const nDer = grab(/(\d+) at half, estimated/);
    const nCor = grab(/(\d+) corridors at half/);
    const mva = grab(/half capacity \(-(\d+) MVA/);
    const rows: [string, string][] = [
      ["Stations in the water", `${n} at surveyed coordinates (UNOSAT 2022 extent)`],
      ["Demand losing supply", `~${Number(mw).toLocaleString("en-PK")} MW, measured locations plus a district-share estimate for modelled ones`],
      ["Worst hit", worst ?? "Punjab, Sindh"],
    ];
    if (gen)
      rows.push(["Generation in the water",
        `~${Number(gen).toLocaleString("en-PK")} MW available (${nOff} plants offline, ${nDer} at half power) - estimated from the flood extent, district-share gated`]);
    if (nCor)
      rows.push(["Corridors",
        `${nCor} at half capacity (−${Number(mva).toLocaleString("en-PK")} MVA) where member lines end at flooded grid stations - estimated; the transfer pool is capped accordingly`]);
    rows.push(["What falls",
      "Connected demand, plus generation and corridor capacity. The shortfall can read as improving because disconnected homes stop counting as unserved - that is damage, not relief."]);
    return {
      sentence: `You repeated the 2022 floods: ${n} grid stations go under water and about ${Number(
        mw
      ).toLocaleString("en-PK")} MW of demand loses supply${
        gen
          ? `; flooded plants and lines take ${Number(gen).toLocaleString(
              "en-PK"
            )} MW of generation with them`
          : ""
      }.`,
      rows,
    };
  }
  if (desc.startsWith("CUT_LOSSES")) {
    const who = grab(/CUT_LOSSES: (.+?) to the NEPRA/) ?? "the chosen DISCOs";
    const mw = grab(/demand -([\d,]+) MW/);
    const rs = grab(/Rs ([\d,]+) bn\/yr/);
    return {
      sentence: `You cut T&D losses to the NEPRA target in ${who}.`,
      rows: [
        ["Loss levels", "FY2024-25 actual vs NEPRA allowed losses, per DISCO (NEPRA SIR 2025; the Pakistan Electricity Review 2026 p.31 reprints the table)"],
        ["Demand effect", `−${mw ?? "?"} MW at the hour: half the excess becomes paid demand (still drawn), half disappears once people pay - estimated split`],
        ["Yearly saving", `~Rs ${rs ?? "?"} billion: NEPRA's own valuation of units lost beyond target`],
      ],
    };
  }
  if (desc.startsWith("HEATWAVE")) {
    const dt = grab(/\+([\d.]+) degC/);
    const label = grab(/\(([^:]+):/) ?? "today";
    const warm = grab(/([\d.]+) warming/);
    const wave = grab(/([\d.]+) wave/);
    const dem = grab(/demand \+(\d+) MW/);
    const sup = grab(/supply -(\d+) MW/);
    const lines = grab(/lines -([\d.]+%)/);
    return {
      sentence: `You ran a ${label === "today" ? "" : label + " "}heatwave of +${dt}\u00b0C${
        label === "today" ? "" : " above today"
      }.`,
      rows: [
        ["Temperature rise", `+${dt}\u00b0C (${warm}\u00b0C baseline warming + ${wave}\u00b0C heatwave)`],
        ["Demand", `+${Number(dem).toLocaleString("en-PK")} MW (377 MW per \u00b0C past 33\u00b0C, measured fit)`],
        ["Generation", `\u2212${Number(sup).toLocaleString("en-PK")} MW (gas \u22120.6%/\u00b0C, solar \u22120.4%/\u00b0C, literature)`],
        ["Line capacity", `\u2212${lines} (ampacity ~1%/\u00b0C; shown on corridors, not in the balance)`],
      ],
    };
  }
  if (desc.startsWith("ADD_PLANT")) {
    const fuel = grab(/fuel=([a-z]+)/) ?? "generation";
    const mw = grab(/nameplate=([\d,.]+)\s*MW/);
    const lat = grab(/lat=([-\d.]+)/);
    const lon = grab(/lon=([-\d.]+)/);
    const cf = desc.match(/\(([^)]*capacity factor[^)]*)\)/i)?.[1]
      ?? desc.match(/→ province=[^(]*\((.+)\)\s*$/)?.[1];
    const noun = fuel === "solar" || fuel === "wind" ? `${fuel} farm` : `${fuel} plant`;
    if (mw) rows.push(["Nameplate capacity", `${mw} MW`]);
    rows.push(["Fuel", fuel]);
    if (lat && lon) rows.push(["Coordinates", `${lat}° N, ${lon}° E`]);
    if (prov) rows.push(["Assigned province", prov]);
    if (cf) rows.push(["Capacity factor", cf]);
    return { sentence: `You added a ${mw ?? ""} MW ${noun}${where}.`.replace("  ", " "), rows };
  }
  if (desc.startsWith("ADD_BATTERY")) {
    const mw = grab(/power=([\d,.]+)\s*MW/);
    const mwh = grab(/energy=([\d,.]+)\s*MWh/);
    const h = grab(/\(([\d.]+)\s*h\)/);
    if (mw) rows.push(["Power rating", `${mw} MW`]);
    if (mwh) rows.push(["Energy", `${mwh} MWh`]);
    if (h) rows.push(["Duration", `${h} hours`]);
    if (prov) rows.push(["Assigned province", prov]);
    return {
      sentence: `You added a ${mw ?? ""} MW battery${h ? ` with ${h} hours of storage` : ""}${prov ? `, in ${prov}` : ""}.`,
      rows,
    };
  }
  if (desc.startsWith("RETIRE_PLANT")) {
    const ref = grab(/RETIRE_PLANT: '([^']+)'/);
    const n = grab(/→ (\d+) plant/);
    const mw = grab(/nameplate=([\d,.]+)\s*MW/);
    if (n) rows.push(["Plants matched", n]);
    if (mw) rows.push(["Nameplate removed", `${mw} MW`]);
    if (prov) rows.push(["Province", prov]);
    return {
      sentence: `You closed ${ref ? featureName(ref) : "a power plant"}${mw ? `, ${mw} MW` : ""}${prov ? `, in ${prov}` : ""}.`,
      rows,
    };
  }
  if (desc.startsWith("ADD_DEMAND")) {
    const mw = grab(/\+([\d,.]+)\s*MW/);
    const loc = grab(/MW at (.+)$/);
    if (mw) rows.push(["Added demand", `${mw} MW`]);
    if (loc) rows.push(["Location", loc]);
    return {
      sentence: `You added ${mw ?? ""} MW of demand${loc ? ` at ${loc}` : ""}.`,
      rows,
    };
  }
  return { sentence: desc, rows };
}

// ── Main exported component ───────────────────────────────────────────────────

export function ScenarioResults({
  result,
  error,
  onClear,
  lastActions,
  shedMode = "loss_based",
  onShedMode,
}: {
  result: ScenarioResponse | null;
  error:  string | null;
  onClear: () => void;
  /** the request actions of the shown run, for the prepared comparison */
  lastActions?: Action[] | null;
  /** how cuts are shared across DISCOs - lifted so the map follows it */
  shedMode?: ShedMode;
  onShedMode?: (m: ShedMode) => void;
}) {
  if (!result && !error) return null;

  const damage = hasDamage(result?.actions);
  const flood = (result?.actions ?? []).some((a) => a.type === "FLOOD_2022");

  return (
    <div className="mt-4 space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow">Scenario result</p>
          {result && (
            <p className="mt-0.5 text-sm font-medium leading-snug text-fg">
              {result.actions && isWorstCase(result.actions)
                ? "You ran a worst-case climate year."
                : result.actions && result.actions.length > 1
                ? `You stacked ${result.actions.length} changes.`
                : describeAction(result.action_desc).sentence}
            </p>
          )}
        </div>
        <button
          onClick={onClear}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line text-faint hover:bg-elevated hover:text-fg"
          aria-label="Clear results"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Error state */}
      {error && (
        <div className="rounded-md border border-danger/30 bg-danger/5 px-4 py-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" strokeWidth={2} />
            <div>
              <p className="text-sm font-semibold text-danger">Couldn&apos;t run this scenario</p>
              <p className="mt-1 whitespace-pre-wrap text-xs text-danger/80">{error}</p>
            </div>
          </div>
        </div>
      )}

      {result && (
        <>
          {/* Scenario context */}
          <div className="flex flex-wrap gap-2 text-[11px] text-faint">
            <span className="pill">
              {result.scenario === "august_peak" ? "August peak" : result.scenario}
            </span>
            {result.temperature_c != null && (
              <span className="pill">{result.temperature_c}°C</span>
            )}
            {result.temp_delta_mw != null && (
              <span className="pill text-warn">
                {result.temp_delta_mw > 0 ? "+" : ""}
                {result.temp_delta_mw.toLocaleString("en-PK")} MW (temp adj.)
              </span>
            )}
          </div>

          {/* Warnings. The flood provenance note is information, not an
              alert, so it renders as plain text rather than an amber box. */}
          {result.warnings.length > 0 && (
            <div className="space-y-1.5">
              {result.warnings.map((w, i) =>
                w.includes("surveyed locations") ||
                w.includes("Supply damage is estimated") ? (
                  <p key={i} className="text-[11px] leading-snug text-muted">
                    {w}
                  </p>
                ) : (
                  <div
                    key={i}
                    className="flex items-start gap-2 rounded-lg border border-warn/30 bg-warn/5 px-3 py-2"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" strokeWidth={2} />
                    <p className="text-xs text-warn">{w}</p>
                  </div>
                )
              )}
            </div>
          )}

          {/* What was applied, in order. No per-change MW: changes interact,
              so a number against each one would not be a real quantity. */}
          {result.actions && result.actions.length > 1 && (
            <div className="rounded-md border border-line bg-elevated/40 px-4 py-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
                Changes applied · {result.actions.length}, in order
              </p>
              <ol className="mt-1.5 space-y-0.5">
                {result.actions.map((a) => (
                  <li key={a.index} className="text-[11px] leading-snug text-fg">
                    <span className="text-faint">{a.index + 1}. </span>
                    {a.sentence.charAt(0).toUpperCase() + a.sentence.slice(1)}
                  </li>
                ))}
              </ol>
              <p className="mt-1.5 text-[10px] leading-snug text-faint">
                Solved as one grid, not as separate runs added together.
              </p>
            </div>
          )}

          {/* Headline. When floods are in the stack, the honest number is
              demand WITHOUT POWER (shortfall + demand the floods cut off):
              otherwise disconnecting flooded homes reads as improvement. */}
          {result.actions?.some((a) => a.type === "FLOOD_2022") ? (
            <WithoutPowerBlock res={result} />
          ) : (
            <HeadlineBlock res={result} />
          )}

          {/* CO2 at the scenario hour. Green only when it falls; a rise is
              red; "no change" is a real result worth saying - at a peak
              with a shortfall every fossil plant already runs, so clean
              additions cut load-shedding, not emissions. */}
          {result.actions && isWorstCase(result.actions) && lastActions && (
            <PreparedCompare base={result} baseActions={lastActions} />
          )}

          {result.emissions && (
            <EmissionsLine
              em={result.emissions}
              damage={damage}
              flood={flood}
              when={
                result.scenario === "peak"
                  ? "at the 11pm peak"
                  : result.scenario === "august_peak"
                  ? "at the August peak"
                  : result.scenario === "night_peak"
                  ? "at the winter evening peak"
                  : "in the average hour"
              }
            />
          )}

          {/* How cuts are shared: hourly load-shedding comparison */}
          {result.load_shedding && (
            <LoadSheddingCard
              ls={result.load_shedding}
              mode={shedMode}
              onMode={onShedMode}
            />
          )}

          {/* DISCO breakdown + district impact (derived allocation) */}
          <DiscoBreakdown res={result} mode={shedMode} />
          <DistrictImpact res={result} mode={shedMode} />

          {/* Battery evening-window analysis - ADD_BATTERY only */}
          {(result.batteries?.length
            ? result.batteries
            : result.battery
            ? [result.battery]
            : []
          ).map((b, i) => (
            <BatteryPanel key={i} b={b} />
          ))}

          {/* Temperature label - verbatim, only if present */}
          {result.temp_label && (
            <div className="rounded-md border border-warn/25 bg-warn/5 px-4 py-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-warn">
                Temperature effect
              </p>
              <p className="mt-1.5 text-xs italic leading-relaxed text-warn/80">
                {result.temp_label}
              </p>
            </div>
          )}

          {/* Province table - plain by default, full breakdown on demand */}
          <div>
            <p className="mb-2 text-xs font-semibold text-fg">Province by province</p>
            <SimpleProvinceTable
              before={result.provinces_before}
              after={result.provinces_after}
              damage={damage}
            />
            <p className="mt-1.5 text-[11px] leading-snug text-faint">
              Spare or short is what a province makes minus what it uses.
              After sharing is what is left once surplus provinces have sent
              power to the ones that are short, so a province with spare
              power reads 0 there: all of it went somewhere it was needed.
            </p>
            <details className="group/full mt-2">
              <summary className="flex cursor-pointer list-none items-center gap-1 text-[11px] font-medium text-amber hover:underline">
                <ChevronRight className="h-3 w-3 transition-transform group-open/full:rotate-90" />
                Show full breakdown
              </summary>
              <div className="mt-2">
                <ProvinceTable
                  before={result.provinces_before}
                  after={result.provinces_after}
                  damage={damage}
                />
              </div>
            </details>
          </div>

          {/* Assumptions - the exact inputs, for anyone who wants them */}
          <details className="group/how">
            <summary className="flex cursor-pointer list-none items-center gap-1 text-[11px] font-medium text-muted transition-colors hover:text-fg">
              <ChevronRight className="h-3 w-3 transition-transform group-open/how:rotate-90" />
              Assumptions
            </summary>
            <div className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-faint">
              {describeAction(result.action_desc).rows.map(([k, v]) => (
                <p key={k}>
                  <strong className="text-muted">{k}:</strong> {v}
                </p>
              ))}
              <p>
                <strong className="text-muted">Moving power between regions:</strong>{" "}
                {result.transfer_model}
              </p>
              <p>
                <strong className="text-muted">Demand assumption:</strong>{" "}
                {result.scenario_label}
              </p>
            </div>
          </details>
        </>
      )}
    </div>
  );
}

// ── Battery evening-window panel (ADD_BATTERY responses) ─────────────────────
// The two things a 23:00 snapshot can't show: the solar contrast (the
// tool's thesis) and the duration effect across 21:00-02:00. All derived.

function BatteryPanel({ b }: { b: BatteryBlock }) {
  const c = b.solar_contrast;
  const maxShort = Math.max(...b.shortfall_before_mw, 1);
  return (
    <div className="space-y-3">
      {/* context: grid-scale storage does not exist yet */}
      <div className="rounded-md border border-ok/40 bg-ok/[0.06] px-4 py-3">
        <p className="text-xs font-semibold text-ok">
          Pakistan currently has no utility-scale grid storage
        </p>
        <p className="mt-1 text-[11px] leading-snug text-muted">
          The country&apos;s battery boom is behind the meter and
          invisible to the grid operator. Grid batteries of this kind are
          planned (a ~1,000 MW project is in the IGCEP pipeline); this
          scenario models one in operation.
        </p>
      </div>
      {/* solar contrast - the thesis in one row */}
      <div className="rounded-md border border-amber/30 bg-amber/5 px-4 py-3">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-amber">
          Same MW, same hour: battery vs solar
        </p>
        <div className="mt-2 grid grid-cols-2 gap-3">
          <div>
            <p className="font-display text-lg font-semibold tabular-nums text-ok">
              {fmt(c.battery_delta_mw, { sign: true })} MW
            </p>
            <p className="text-[10px] text-faint">
              {fmt(c.capacity_mw)} MW battery · shortfall change at 23:00
            </p>
          </div>
          <div>
            <p className="font-display text-lg font-semibold tabular-nums text-muted">
              {fmt(c.solar_delta_mw, { sign: true })} MW
            </p>
            <p className="text-[10px] text-faint">
              {fmt(c.capacity_mw)} MW solar · shortfall change at 23:00
            </p>
          </div>
        </div>
        <p className="mt-2 text-[10px] italic leading-snug text-faint">{c.note}</p>
      </div>

      {/* evening shortfall curve, before vs after */}
      <div className="rounded-md border border-line bg-elevated/60 px-4 py-3">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
          Evening shortfall · {b.window}
        </p>
        <div className="mt-2 flex items-end justify-between gap-1.5">
          {b.hours.map((h, i) => (
            <div key={h} className="flex flex-1 flex-col items-center gap-0.5">
              <span className="text-[9px] tabular-nums text-faint">
                {b.shortfall_before_mw[i] > 0
                  ? Math.round(b.shortfall_before_mw[i]).toLocaleString("en-PK")
                  : ""}
              </span>
              <div className="relative flex h-20 w-full items-end justify-center gap-[3px]">
                <div
                  className="w-[38%] rounded-t bg-line"
                  style={{ height: `${(b.shortfall_before_mw[i] / maxShort) * 100}%` }}
                  title={`before: ${b.shortfall_before_mw[i]} MW`}
                />
                <div
                  className="w-[38%] rounded-t bg-warn"
                  style={{ height: `${(b.shortfall_after_mw[i] / maxShort) * 100}%` }}
                  title={`after: ${b.shortfall_after_mw[i]} MW`}
                />
              </div>
              <span className="text-[9px] tabular-nums text-faint">{h}</span>
            </div>
          ))}
        </div>
        <div className="mt-1.5 flex items-center gap-4 text-[10px] text-faint">
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-sm bg-line" /> before
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-sm bg-warn" /> with battery
          </span>
          <span className="ml-auto tabular-nums">
            unserved energy {fmt(b.unserved_energy_before_mwh)} →{" "}
            {fmt(b.unserved_energy_after_mwh)} MWh
          </span>
        </div>
        <p className="mt-2 text-[10px] leading-snug text-faint">
          Energy used: {fmt(b.energy_used_mwh)} of {fmt(b.energy_mwh)} MWh.
          Power sets how much of each hour's shortfall the battery covers.
          Hours set how much of the window it lasts. Charging: needs ~{fmt(b.charging.required_draw_mw)} MW
          of daytime surplus ({fmt(b.charging.daytime_surplus_mw)} MW available
          {b.charging.sufficient ? ", sufficient" : ", INSUFFICIENT"}).
        </p>
      </div>

    </div>
  );
}

/* ── DISCO and district impact (derived allocation) ──────────────────
   Chain: province unserved (engine result) -> deficit DISCOs pro-rata
   to their base residual deficit (disco_balance.json) -> districts by
   base-year demand share (district_demand.json). Derived. */

export interface BalanceBase {
  discos: {
    disco: string;
    zone: string;
    demand_2300_mw: number;
    avail_supply_mw: number;
  }[];
  districts: Record<
    string,
    { name: string; disco: string | null; mw: number[] }
  >;
}

let baseCache: BalanceBase | null = null;

export function useBalanceBase(): BalanceBase | null {
  const [base, setBase] = useState<BalanceBase | null>(baseCache);
  useEffect(() => {
    if (baseCache) return;
    let live = true;
    Promise.all([
      fetch("/data/disco_balance.json").then((r) => r.json()),
      fetch("/data/district_demand.json").then((r) => r.json()),
    ])
      .then(([bal, dd]) => {
        if (!live) return;
        baseCache = { discos: bal.discos, districts: dd.districts };
        setBase(baseCache);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return base;
}

export function provinceUnserved(rows: ProvinceRow[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    if (r.province === "SYSTEM") continue;
    out[r.province] = Math.max(0, -(r.delivered_balance_mw ?? 0));
  }
  return out;
}

export function nationalUnserved(rows: ProvinceRow[]): number {
  return Object.values(provinceUnserved(rows)).reduce((a, b) => a + b, 0);
}

/* ── How cuts are shared ──────────────────────────────────────────────
   equal        every DISCO sheds the same share of its load (pro rata).
   loss_based   today's practice: cuts go to DISCOs in proportion to
                their AT&C losses above the system average (wire losses
                plus unpaid bills); low-loss DISCOs are touched only
                after the high-loss group is fully shed. Derived. */
export type ShedMode = "equal" | "loss_based";

export const SHED_MODES: { id: ShedMode; label: string }[] = [
  { id: "loss_based", label: "Loss-based (today's practice)" },
  { id: "equal", label: "Equal hours" },
];

let lossesCache: DiscoLossesFile | null = null;

/** FY25 DISCO losses (NEPRA SIR 2025 derived file). Cached for the tab. */
export function useDiscoLosses(): DiscoLossesFile | null {
  const [losses, setLosses] = useState<DiscoLossesFile | null>(lossesCache);
  useEffect(() => {
    if (lossesCache) return;
    fetch("/data/disco_losses.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j) {
          lossesCache = j;
          setLosses(j);
        }
      })
      .catch(() => {});
  }, []);
  return losses;
}

/** Waterfill: split `total` proportional to `weights`, capped per key,
    like the engine's pool rule. Anything the weighted group cannot take
    is left to the caller. */
function rationShare(
  total: number,
  weights: Record<string, number>,
  caps: Record<string, number>
): Record<string, number> {
  const alloc: Record<string, number> = {};
  for (const k in caps) alloc[k] = 0;
  let active = Object.keys(caps).filter(
    (k) => (weights[k] ?? 0) > 0 && caps[k] > 1e-9
  );
  let rem = total;
  for (let i = 0; i <= Object.keys(caps).length; i++) {
    if (rem <= 1e-9 || active.length === 0) break;
    const wsum = active.reduce((s, k) => s + weights[k], 0);
    const over = active.filter(
      (k) => alloc[k] + (rem * weights[k]) / wsum > caps[k] + 1e-9
    );
    if (over.length === 0) {
      for (const k of active) alloc[k] += (rem * weights[k]) / wsum;
      break;
    }
    for (const k of over) {
      rem -= caps[k] - alloc[k];
      alloc[k] = caps[k];
    }
    active = active.filter((k) => !over.includes(k));
  }
  return alloc;
}

/** Each zone's unserved MW shared across its DISCOs under the chosen
    rule. Capped at each DISCO's demand; overflow spills pro rata to the
    DISCOs with headroom left. Derived allocation. */
export function discoUnservedFrom(
  base: BalanceBase,
  rows: ProvinceRow[],
  losses: DiscoLossesFile | null,
  mode: ShedMode = "loss_based"
): Record<string, number> {
  const pu = provinceUnserved(rows);
  const atc: Record<string, number> = {};
  for (const d of losses?.discos ?? []) atc[d.disco] = d.atc_pct;
  const avg = losses?.atc_avg_pct ?? 0;
  const zones: Record<string, typeof base.discos> = {};
  for (const d of base.discos) (zones[d.zone] ??= []).push(d);
  const out: Record<string, number> = {};
  for (const [zone, members] of Object.entries(zones)) {
    const S = pu[zone] ?? 0;
    const dem: Record<string, number> = {};
    for (const m of members) dem[m.disco] = m.demand_2300_mw;
    let weights: Record<string, number> = { ...dem };
    if (mode === "loss_based" && losses) {
      weights = {};
      for (const m of members)
        weights[m.disco] =
          m.demand_2300_mw * Math.max(0, (atc[m.disco] ?? avg) - avg);
      if (Object.values(weights).every((w) => w <= 0)) weights = { ...dem };
    }
    const alloc = rationShare(S, weights, dem);
    const used = Object.values(alloc).reduce((a, b) => a + b, 0);
    if (S - used > 1e-6) {
      const head: Record<string, number> = {};
      const w2: Record<string, number> = {};
      for (const m of members) {
        head[m.disco] = dem[m.disco] - alloc[m.disco];
        w2[m.disco] = head[m.disco] > 1e-9 ? dem[m.disco] : 0;
      }
      const spill = rationShare(S - used, w2, head);
      for (const k in spill) alloc[k] += spill[k];
    }
    Object.assign(out, alloc);
  }
  return out;
}

export function districtAlloc(
  base: BalanceBase,
  discoU: Record<string, number>
): { pcode: string; name: string; disco: string; mw: number }[] {
  const discoBase: Record<string, number> = {};
  for (const d of Object.values(base.districts)) {
    if (d.disco && d.mw[0] > 0)
      discoBase[d.disco] = (discoBase[d.disco] ?? 0) + d.mw[0];
  }
  const out: { pcode: string; name: string; disco: string; mw: number }[] = [];
  for (const [pcode, d] of Object.entries(base.districts)) {
    if (!d.disco || d.mw[0] <= 0) continue;
    out.push({
      pcode,
      name: d.name,
      disco: d.disco,
      mw: (discoU[d.disco] ?? 0) * (d.mw[0] / discoBase[d.disco]),
    });
  }
  return out;
}

/* ── Headline: the evening shortfall, before and after ──────────────── */

/* ── "What if we'd prepared?" ────────────────────────────────────────
   Reruns the same worst-case year with an illustrative preparation
   package stacked on top and shows both side by side. Packages are
   planning illustrations, not forecasts, and say so; costs use the
   IRENA 2024 unit capex already cited in the siting engine. */

const PKG = {
  modest: { battery_mw: 2000, wind_mw: 1000, label: "Modest" },
  ambitious: { battery_mw: 5000, wind_mw: 3000, label: "Ambitious" },
};
// IRENA Renewable Power Generation Costs in 2024 (the siting engine's
// own constants): onshore wind 1.041 M$/MW; 4 h utility battery
// 192 $/kWh x 4,000 kWh/MW = 0.768 M$/MW. ESTIMATED.
const WIND_M_PER_MW = 1.041;
const BATT_M_PER_MW = 0.768;

function packageActions(batteryMw: number, windMw: number): Action[] {
  const acts: Action[] = [];
  if (batteryMw >= 4000) {
    acts.push(
      { type: "ADD_BATTERY", power_mw: Math.round(batteryMw / 2), duration_h: 4, province: "Punjab" },
      { type: "ADD_BATTERY", power_mw: Math.round(batteryMw / 2), duration_h: 4, province: "Sindh" },
    );
  } else if (batteryMw > 0) {
    acts.push({ type: "ADD_BATTERY", power_mw: batteryMw, duration_h: 4, province: "Punjab" });
  }
  if (windMw > 0) {
    acts.push({
      type: "ADD_PLANT", fuel: "wind", capacity_mw: windMw,
      lat: 25.02, lon: 68.065,
      name: `Preparation wind ${windMw} MW (Jhimpir corridor)`,
    });
  }
  return acts;
}

function withoutPower(res: ScenarioResponse): number {
  // Per-province unserved after transfers, not the system row: with the
  // flood's corridor caps a province can be short while the country is
  // in surplus, and that shortfall is real.
  const uA = nationalUnserved(res.provinces_after);
  const flood = (res.actions ?? [])
    .filter((a) => a.type === "FLOOD_2022")
    .reduce((s, a) => s + (a.exposed_mw ?? 0), 0);
  return uA + flood;
}

let floodCutCache: Record<string, number> | null = null;

/** District name -> MW the 2022 flood extent cuts there (derived allocation,
    from the district climate-risk build). Cached for the session. */
export function useFloodCut(): Record<string, number> | null {
  const [floodCut, setFloodCut] = useState<Record<string, number> | null>(floodCutCache);
  useEffect(() => {
    if (floodCutCache) return;
    fetch("/data/district_climate_risk.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!j) return;
        floodCutCache = Object.fromEntries(
          Object.entries(j.districts as Record<string, { flood_cut_mw?: number }>)
            .map(([n, d]) => [n, d.flood_cut_mw ?? 0])
            .filter(([, v]) => (v as number) > 0)
        );
        setFloodCut(floodCutCache);
      })
      .catch(() => {});
  }, []);
  return floodCut;
}

function worstDistricts(
  base: BalanceBase,
  res: ScenarioResponse,
  floodCut: Record<string, number>,
  losses: DiscoLossesFile | null
): { name: string; mw: number }[] {
  const alloc = districtAlloc(
    base, discoUnservedFrom(base, res.provinces_after, losses));
  const byName: Record<string, number> = {};
  for (const d of alloc) byName[d.name] = (byName[d.name] ?? 0) + d.mw;
  const hasFlood = (res.actions ?? []).some((a) => a.type === "FLOOD_2022");
  if (hasFlood)
    for (const [n, mw] of Object.entries(floodCut))
      byName[n] = (byName[n] ?? 0) + mw;
  return Object.entries(byName)
    .map(([name, mw]) => ({ name, mw }))
    .sort((a, b) => b.mw - a.mw)
    .slice(0, 5);
}

function PreparedCompare({
  base,
  baseActions,
  gapLabel = "worst-case gap",
}: {
  base: ScenarioResponse;
  baseActions: Action[];
  gapLabel?: string;
}) {
  const [preset, setPreset] = useState<keyof typeof PKG>("modest");
  const [batteryMw, setBatteryMw] = useState(PKG.modest.battery_mw);
  const [windMw, setWindMw] = useState(PKG.modest.wind_mw);
  const [running, setRunning] = useState(false);
  const [prepared, setPrepared] = useState<ScenarioResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const balBase = useBalanceBase();
  const floodCut = useFloodCut();
  const discoLosses = useDiscoLosses();

  const costBn =
    (batteryMw * BATT_M_PER_MW + windMw * WIND_M_PER_MW) / 1000;

  function pick(k: keyof typeof PKG) {
    setPreset(k);
    setBatteryMw(PKG[k].battery_mw);
    setWindMw(PKG[k].wind_mw);
    setPrepared(null);
  }

  async function run() {
    setRunning(true);
    setErr(null);
    try {
      const res = await postScenario({
        actions: [...baseActions, ...packageActions(batteryMw, windMw)],
        scenario: (base.scenario as "peak") ?? "peak",
      });
      setPrepared(res);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  }

  const beforeTotal = withoutPower(base);
  const afterTotal = prepared ? withoutPower(prepared) : null;
  const chargeShort = prepared?.batteries?.filter(
    (b) => !b.charging.sufficient
  );
  const fmtB = (n: number) => n.toLocaleString("en-PK", { maximumFractionDigits: 0 });

  return (
    <div className="rounded-md border border-line bg-panel p-4">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
        What if we{"\u2019"}d prepared?
      </p>
      <p className="mt-1 text-[11px] leading-snug text-muted">
        Rerun the same year with a preparation package built beforehand.
        Illustrative planning packages, not forecasts; sizes are editable.
      </p>
      <div className="mt-2 flex gap-1">
        {(Object.keys(PKG) as (keyof typeof PKG)[]).map((k) => (
          <button
            key={k}
            onClick={() => pick(k)}
            aria-pressed={preset === k}
            className={`flex-1 rounded-[3px] border px-2 py-1.5 text-[11px] ${
              preset === k
                ? "border-amber bg-elevated font-semibold text-fg"
                : "border-line text-muted hover:text-fg"
            }`}
          >
            {PKG[k].label}: {fmtB(PKG[k].battery_mw)} MW batteries +{" "}
            {fmtB(PKG[k].wind_mw)} MW wind
          </button>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <label className="text-[10px] font-semibold uppercase tracking-wider text-faint">
          Batteries, MW (4 h{batteryMw >= 4000 ? ", split Punjab/Sindh" : ", Punjab"})
          <input
            type="number"
            min={0}
            max={8000}
            step={500}
            value={batteryMw}
            onChange={(e) => { setBatteryMw(Number(e.target.value)); setPrepared(null); }}
            className="mt-1 w-full rounded-[3px] border border-line bg-elevated px-2 py-1.5 text-xs font-normal normal-case tracking-normal text-fg"
          />
        </label>
        <label className="text-[10px] font-semibold uppercase tracking-wider text-faint">
          Corridor wind, MW (Jhimpir)
          <input
            type="number"
            min={0}
            max={6000}
            step={500}
            value={windMw}
            onChange={(e) => { setWindMw(Number(e.target.value)); setPrepared(null); }}
            className="mt-1 w-full rounded-[3px] border border-line bg-elevated px-2 py-1.5 text-xs font-normal normal-case tracking-normal text-fg"
          />
        </label>
      </div>
      <p className="mt-1.5 text-[11px] text-muted">
        This package costs roughly{" "}
        <span className="font-semibold text-fg">
          ${costBn.toFixed(1)} billion
        </span>{" "}
        (IRENA 2024 unit costs: wind $1.04M/MW, 4 h battery $0.77M/MW
        {"\u2009\u2013\u2009"}estimated, excludes grid connection).
      </p>
      <button
        onClick={run}
        disabled={running || (batteryMw <= 0 && windMw <= 0)}
        className="mt-2 inline-flex w-full items-center justify-center rounded-[3px] bg-fg px-3 py-2 text-xs font-semibold text-panel transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {running ? "Running the prepared year\u2026" : "Run the prepared year"}
      </button>
      {err && <p className="mt-2 text-[11px] text-danger">{err}</p>}

      {prepared && afterTotal !== null && (
        <div className="mt-3 border-t border-line pt-3">
          <div className="grid grid-cols-2 gap-3">
            {[
              { title: "Unprepared", res: base, total: beforeTotal },
              { title: "Prepared", res: prepared, total: afterTotal },
            ].map(({ title, res, total }) => (
              <div key={title}>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
                  {title}
                </p>
                <p className="mt-0.5 font-display text-xl font-extrabold tabular-nums text-fg">
                  {fmt(total)}{" "}
                  <span className="text-xs font-normal text-muted">
                    MW without power
                  </span>
                </p>
                <p className="text-[11px] tabular-nums text-muted">
                  {fmt(res.emissions?.after_t_per_h ?? 0)} t CO{"\u2082"}/h
                </p>
                {balBase && floodCut && (
                  <ul className="mt-1.5 space-y-0.5">
                    {worstDistricts(balBase, res, floodCut, discoLosses).map((d) => (
                      <li
                        key={d.name}
                        className="flex justify-between text-[11px]"
                      >
                        <span className="text-fg">{d.name}</span>
                        <span className="tabular-nums text-muted">
                          {fmt(d.mw)} MW
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11px] leading-snug text-fg">
            The package closes{" "}
            <span className="font-semibold">
              {fmt(Math.max(0, beforeTotal - afterTotal))} MW
            </span>{" "}
            of the {gapLabel}
            {beforeTotal > 0
              ? ` (${Math.round(((beforeTotal - afterTotal) / beforeTotal) * 100)}%)`
              : ""}
            .
          </p>
          {Math.max(0, -prepared.system_after_mw) < 1 &&
            afterTotal > 0 && (
              <p className="mt-1.5 text-[11px] leading-snug text-muted">
                What remains is almost entirely flood-disconnected demand.
                No amount of generation reconnects a station under water
                {"\u2009\u2013\u2009"}closing the rest means
                flood-proofing the distribution network, not building more
                megawatts. That is why a bigger package stops helping here.
              </p>
            )}
          {chargeShort && chargeShort.length > 0 && (
            <p className="mt-1.5 text-[11px] leading-snug text-danger">
              The batteries cannot fully charge in this year: drought and
              heat shrink the midday surplus they charge from
              {chargeShort[0]
                ? ` (${fmt(chargeShort[0].charging.daytime_surplus_mw)} MW available vs ${fmt(chargeShort[0].charging.required_draw_mw)} MW needed)`
                : ""}
              . The evening delivery shown already reflects that limit only
              at the rated hour; treat the prepared number as the optimistic
              end.
            </p>
          )}
          <p className="mt-1.5 text-[10px] leading-snug text-faint">
            Worst-hit districts share the without-power convention: allocated
            unserved MW plus flood-disconnected demand. District shares are
            derived allocations, not measurements.
          </p>
        </div>
      )}
    </div>
  );
}

/* ── The worst-case year: two moments, one card ──────────────────────
   June and August are different grids: pre-monsoon scarcity vs monsoon
   plenty with flood disconnection. Each moment's components are the
   actions' own inputs and sum to the solved total (within rounding). */
export function WorstYearCard({
  pair,
  juneActions,
  onClear,
}: {
  pair: { june: ScenarioResponse; august: ScenarioResponse };
  juneActions: Action[];
  onClear: () => void;
}) {
  const j = pair.june;
  const a = pair.august;
  const jToday = Math.max(0, -j.system_before_mw);
  const jTotal = Math.max(0, -j.system_after_mw);
  const dr = (j.actions ?? []).find((x) => x.type === "DROUGHT");
  const hw = (j.actions ?? []).find((x) => x.type === "HEATWAVE");
  const fl = (a.actions ?? []).find((x) => x.type === "FLOOD_2022");
  // per-province unserved: the flood's corridor caps can leave a province
  // short while the system row still shows a surplus
  const aShort = nationalUnserved(a.provinces_after);
  const aCut = fl?.exposed_mw ?? 0;
  const aTotal = aShort + aCut;
  const aBaseSurplus = Math.max(0, a.system_before_mw);

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
            Scenario result
          </p>
          <p className="mt-0.5 text-sm font-medium leading-snug text-fg">
            You ran a worst-case climate year. It hits twice.
          </p>
        </div>
        <button
          onClick={onClear}
          aria-label="Clear result"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-faint hover:bg-elevated hover:text-fg"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <p className="text-sm leading-relaxed text-fg">
        In June, drought and heat leave{" "}
        <span className="font-semibold">{fmt(jTotal)} MW</span> without
        power at the 11pm peak. In August, floods cut off{" "}
        <span className="font-semibold">{fmt(aCut)} MW</span>
        {aShort > 0.5
          ? ` and leave ${fmt(aShort)} MW more short because plants and grid lines are down.`
          : "; the monsoon grid absorbs the plant and corridor damage."}
      </p>

      {/* June */}
      <div className="rounded-md border border-line bg-panel p-4">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
          June {"\u00b7"} drought + heatwave at the 11pm peak
        </p>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-3">
          <span className="font-display text-2xl font-extrabold tabular-nums">
            <span className="text-muted">{fmt(jToday)}</span>
            <span className="px-1.5 text-base font-normal text-faint"> to </span>
            <span className="text-danger">{fmt(jTotal)}</span>
          </span>
          <span className="text-sm font-semibold text-muted">MW without power</span>
        </div>
        <ul className="mt-2 space-y-0.5 text-[11px] tabular-nums">
          <li className="flex justify-between">
            <span className="text-muted">Today{"\u2019"}s gap</span>
            <span className="text-fg">{fmt(jToday)} MW</span>
          </li>
          <li className="flex justify-between">
            <span className="text-muted">Drought takes hydro (June-2022 level)</span>
            <span className="text-fg">+{fmt(dr?.hydro_lost_mw ?? 0)} MW</span>
          </li>
          <li className="flex justify-between">
            <span className="text-muted">Heatwave raises demand (+{(hw?.delta_c ?? 0).toFixed(1)}{"\u00b0"}C)</span>
            <span className="text-fg">+{fmt(hw?.demand_rise_mw ?? 0)} MW</span>
          </li>
          <li className="flex justify-between">
            <span className="text-muted">Heat derates gas plants</span>
            <span className="text-fg">+{fmt(hw?.supply_fall_mw ?? 0)} MW</span>
          </li>
          <li className="flex justify-between border-t border-line pt-1 font-semibold">
            <span className="text-fg">Sum (= solved total, within rounding)</span>
            <span className="text-fg">
              {fmt(jToday + (dr?.hydro_lost_mw ?? 0) + (hw?.demand_rise_mw ?? 0) + (hw?.supply_fall_mw ?? 0))} MW
            </span>
          </li>
        </ul>
        {j.emissions && (
          <p className="mt-2 text-[11px] text-muted">
            Emissions at the June peak: {fmt(j.emissions.before_t_per_h)}{" "}
            {"\u2192"} {fmt(j.emissions.after_t_per_h)} t CO{"\u2082"}/h
            {Math.abs(j.emissions.delta_t_per_h) <= 0.5
              ? " (unchanged - every fossil plant already runs)"
              : j.emissions.delta_t_per_h < 0
              ? " (the derated gas fleet burns less while more load sheds)"
              : ""}
            .
          </p>
        )}
      </div>

      <PreparedCompare base={j} baseActions={juneActions} gapLabel="June gap" />

      {/* August */}
      <div className="rounded-md border border-line bg-panel p-4">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
          August {"\u00b7"} 2022-level floods at the monsoon binding hour
        </p>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-3">
          <span className="font-display text-2xl font-extrabold tabular-nums text-danger">
            {fmt(aTotal)}
          </span>
          <span className="text-sm font-semibold text-muted">
            MW without power
          </span>
        </div>
        <ul className="mt-2 space-y-0.5 text-[11px] tabular-nums">
          <li className="flex justify-between">
            <span className="text-muted">
              August grid before the floods (measured hour: 01-Aug 00:00,
              monsoon hydro)
            </span>
            <span className="text-fg">+{fmt(aBaseSurplus)} MW spare</span>
          </li>
          <li className="flex justify-between">
            <span className="text-muted">
              Demand cut off by the water ({fl?.stations_offline ?? 0} stations
              at surveyed locations)
            </span>
            <span className="text-fg">{fmt(aCut)} MW</span>
          </li>
          {aShort > 0.5 && (
            <li className="flex justify-between">
              <span className="text-muted">
                Short because plants and grid lines are down
              </span>
              <span className="text-fg">{fmt(aShort)} MW</span>
            </li>
          )}
          <li className="flex justify-between border-t border-line pt-1 font-semibold">
            <span className="text-fg">Total without power</span>
            <span className="text-fg">{fmt(aTotal)} MW</span>
          </li>
        </ul>
        {(fl?.supply_cut_mw ?? 0) > 0.5 && (
          <p className="mt-2 text-[11px] leading-snug text-muted">
            The water also takes out {fmt(fl?.supply_cut_mw)} MW of
            generation ({fl?.plants_offline} plants offline,{" "}
            {fl?.plants_derated} at half power) and cuts{" "}
            {fmt(fl?.corridor_capacity_cut_mw)} MVA of corridor capacity.
            Estimated from the flood extent.
            {aShort <= 0.5 && " The monsoon surplus absorbs it at this hour."}
          </p>
        )}
        <p className="mt-2 text-[11px] leading-snug text-muted">
          Generation cannot reconnect flooded areas {"\u2013"} no package of
          plants or batteries touches this number. It needs flood-proofed
          grid stations and distribution lines.
        </p>
        {a.emissions && (
          <p className="mt-1.5 text-[11px] text-muted">
            Emissions at the August hour: {fmt(a.emissions.before_t_per_h)}{" "}
            {"\u2192"} {fmt(a.emissions.after_t_per_h)} t CO{"\u2082"}/h
            (demand the floods disconnect no longer gets served).
          </p>
        )}
      </div>

      <details className="rounded-md border border-line bg-panel px-4 py-3">
        <summary className="cursor-pointer text-[11px] font-semibold text-muted">
          Assumptions
        </summary>
        <ul className="mt-2 space-y-1 text-[11px] leading-snug text-muted">
          <li>
            June moment: the engine{"\u2019"}s FY25 evening peak (29,201 MW
            measured) with hydro scaled to its June-2022 low (NEPRA FCA over
            SIR capacity) and a 2050 SSP5-8.5 heatwave (+1.8{"\u00b0"}C CMIP6
            median + 3.0{"\u00b0"}C wave; 377 MW/{"\u00b0"}C measured demand
            slope, gas {"\u2212"}0.6%/{"\u00b0"}C, literature).
          </li>
          <li>
            August moment: measured FY25 August binding hour (01-Aug-2024
            00:00, 27,132 MW) with hydro and wind availability measured at
            that hour (0.56 / 0.52); floods per the UNOSAT flood-peak extent
            and UNOSAT{"\u2019"}s own district table.
          </li>
          <li>
            The two moments are separate solves {"\u2013"} drought, heat and
            floods never share one hour, because pre-monsoon scarcity and
            monsoon floods do not coexist.
          </li>
        </ul>
      </details>
    </div>
  );
}

function isWorstCase(actions: { type: string }[]): boolean {
  const t = new Set(actions.map((a) => a.type));
  return t.has("DROUGHT") && t.has("HEATWAVE") && t.has("FLOOD_2022");
}

/* Shortfall plus flood-disconnected demand, so "worse" always reads worse.
   Per-province unserved, not the system row: the flood's corridor caps can
   leave a province short while the country holds a surplus. */
function WithoutPowerBlock({ res }: { res: ScenarioResponse }) {
  const uB = nationalUnserved(res.provinces_before);
  const uA = nationalUnserved(res.provinces_after);
  const fl = (res.actions ?? []).find((a) => a.type === "FLOOD_2022");
  const floodCut = (res.actions ?? [])
    .filter((a) => a.type === "FLOOD_2022")
    .reduce((s, a) => s + (a.exposed_mw ?? 0), 0);
  const total = uA + floodCut;
  const worst = isWorstCase(res.actions ?? []);
  const drought = (res.actions ?? []).find((a) => a.type === "DROUGHT");
  const heat = (res.actions ?? []).find((a) => a.type === "HEATWAVE");
  const when =
    res.scenario === "peak"
      ? "the 11pm peak"
      : res.scenario === "august_peak"
      ? "the August peak"
      : res.scenario_label;
  const whenCap = when.charAt(0).toUpperCase() + when.slice(1);
  const scale = Math.max(total, uB, 1);
  return (
    <div className="rounded-md border border-line bg-panel p-4">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
        Demand without power at {when}
      </p>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span
          className={`font-display text-2xl font-extrabold tabular-nums ${
            total > 0.5 ? "text-danger" : "text-fg"
          }`}
        >
          {fmt(total)}
        </span>
        <span className="text-sm font-semibold text-muted">
          MW without power
        </span>
        {uB > 0.5 && total > uB + 0.5 && (
          <span className="rounded-full bg-danger/10 px-2.5 py-0.5 text-xs font-bold tabular-nums text-danger">
            +{fmt(total - uB)} MW
          </span>
        )}
      </div>
      <p className="mt-2 text-sm leading-relaxed text-fg">
        {worst
          ? `In a worst-case climate year, about ${fmt(total)} MW of demand ` +
            `goes without power at ${when}, compared with ${fmt(uB)} MW today. ` +
            `Drought takes ${fmt(drought?.hydro_lost_mw ?? 0)} MW of hydro, ` +
            `the heatwave adds ${fmt(heat?.demand_rise_mw ?? 0)} MW of demand ` +
            `and removes ${fmt(heat?.supply_fall_mw ?? 0)} MW of generation, ` +
            `and the floods cut off ${fmt(floodCut)} MW of demand.`
          : uB <= 0.5
          ? `Normally at ${when}, everyone gets power. After the floods, ` +
            `about ${fmt(total)} MW of demand loses it: ${fmt(floodCut)} MW ` +
            `cut off by water` +
            (uA > 0.5
              ? `, ${fmt(uA)} MW short because plants and grid lines are down.`
              : `. The grid absorbs the plant and corridor damage at this hour.`)
          : `${whenCap} is already ${fmt(uB)} MW short. After the floods, ` +
            `about ${fmt(total)} MW of demand is without power: ` +
            `${fmt(floodCut)} MW cut off by water, ${fmt(uA)} MW short ` +
            `because plants and grid lines are down.`}
      </p>
      {/* The parts, as one bar: cut off (lighter red) + still short (darker
          red) = the total without power. Damage is never green. */}
      {total > 0.5 && (
        <div className="mt-3">
          <div className="flex h-4 w-full overflow-hidden rounded bg-line/25">
            <div
              className="h-4 bg-danger/45 transition-all duration-500"
              style={{ width: `${(floodCut / scale) * 100}%` }}
              title={`${fmt(floodCut)} MW cut off by water`}
            />
            <div
              className="h-4 bg-danger/85 transition-all duration-500"
              style={{ width: `${(uA / scale) * 100}%` }}
              title={`${fmt(uA)} MW short`}
            />
          </div>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[11px]">
            {floodCut > 0.5 && (
              <span className="tabular-nums text-danger">
                <span className="mr-1 inline-block h-2 w-2 rounded-sm bg-danger/45 align-middle" />
                {fmt(floodCut)} MW cut off by water
              </span>
            )}
            {uA > 0.5 && (
              <span className="tabular-nums text-danger">
                <span className="mr-1 inline-block h-2 w-2 rounded-sm bg-danger/85 align-middle" />
                {fmt(uA)} MW short
              </span>
            )}
          </div>
        </div>
      )}
      {fl && (fl.supply_cut_mw ?? 0) > 0.5 && (
        <p className="mt-2 text-[11px] leading-snug text-muted">
          The water also takes out {fmt(fl.supply_cut_mw)} MW of generation
          ({fl.plants_offline} plants offline, {fl.plants_derated} at half
          power) and cuts {fmt(fl.corridor_capacity_cut_mw)} MVA of corridor
          capacity, half of {fl.corridor_cuts?.length ?? 0} routes. Estimated
          from the flood extent.
        </p>
      )}
    </div>
  );
}

function EmissionsLine({
  em,
  when,
  damage,
  flood,
}: {
  em: EmissionsBlock;
  when: string;
  damage?: boolean;
  flood?: boolean;
}) {
  const d = em.delta_t_per_h;
  /* In damage runs a fall is never good news, so it reads neutral grey;
     green stays reserved for interventions that cut emissions. */
  const cls =
    d < -0.5 ? (damage ? "text-muted" : "text-ok") : d > 0.5 ? "text-danger" : "text-muted";
  const word =
    d < -0.5
      ? `${fmt(Math.abs(d))} tonnes less`
      : d > 0.5
      ? `${fmt(d)} tonnes more`
      : "no change";
  return (
    <div className="rounded-md border border-line bg-panel px-4 py-3">
      <p className="text-sm leading-relaxed text-fg">
        Emissions {when}: {fmt(em.before_t_per_h)} {"\u2192"}{" "}
        {fmt(em.after_t_per_h)} tonnes of CO{"\u2082"} per hour.{" "}
        <span className={`font-semibold ${cls}`}>{word}</span>
        {d < -0.5 && flood && (
          <span className="text-muted">
            . Emissions fall only because flooded areas use no power.
          </span>
        )}
        {Math.abs(d) <= 0.5 && em.all_running_after && (
          <span className="text-muted">
            {" "}
            - every fossil plant is already running to cover the shortfall,
            so this change moves load-shedding, not the smoke.
          </span>
        )}
      </p>
    </div>
  );
}

function HeadlineBlock({ res }: { res: ScenarioResponse }) {
  const uB = nationalUnserved(res.provinces_before);
  const uA = nationalUnserved(res.provinces_after);
  const delta = uA - uB;
  const pct = uB > 0 ? (delta / uB) * 100 : 0;
  const scale = Math.max(uB, uA, 1);
  const isSolar = /fuel=solar/.test(res.action_desc);
  const capMatch = res.action_desc.match(/nameplate=([\d,\.]+)/);
  const cap = capMatch ? Number(capMatch[1].replace(/,/g, "")) : null;
  const batteryWouldCut = cap != null ? Math.min(cap, uB) : null;

  /* The hour is named rather than left as "the peak scenario": the whole
     point of the number is that it is the hour the country runs short. */
  const when = res.scenario === "peak" ? "the 11pm peak" : res.scenario_label;
  const cut = Math.abs(delta);
  const cl = (res.actions ?? []).find((a) => a.type === "CUT_LOSSES");
  const clWho =
    cl && (cl.discos?.length ?? 0) >= 8
      ? "every DISCO"
      : cl?.discos?.join(", ") ?? "";
  const clRs = cl?.rs_bn_saved;
  const sentence =
    cl && res.actions?.length === 1 && uB > 0.5 && delta < -0.5
      ? `If ${clWho === "every DISCO" ? "every DISCO" : clWho} hit ` +
        `${clWho === "every DISCO" || (cl.discos?.length ?? 0) > 1 ? "their loss targets" : "its loss target"}, ` +
        `the ${res.scenario === "peak" ? "11pm" : ""} shortfall falls from ` +
        `${fmt(uB)} to ${fmt(uA)} MW and the sector saves about ` +
        `Rs ${fmt(clRs)} billion a year.`
      : (uB <= 0.5
          ? `There is no shortfall to cut at ${when} in this scenario.`
          : Math.abs(delta) < 0.5
          ? `At ${when}, this leaves the shortfall unchanged at ${fmt(uB)} MW.`
          : delta < 0
          ? `At ${when}, this cuts the shortfall from ${fmt(uB)} MW to ${fmt(uA)} MW. ${fmt(cut)} MW less load-shedding, about ${Math.abs(pct).toFixed(0)}% of the gap.`
          : `At ${when}, this raises the shortfall from ${fmt(uB)} MW to ${fmt(uA)} MW. ${fmt(cut)} MW more load-shedding, about ${Math.abs(pct).toFixed(0)}% worse.`) +
        (cl && (clRs ?? 0) > 0
          ? ` The loss cut saves about Rs ${fmt(clRs)} billion a year (NEPRA valuation).`
          : "");

  return (
    <div className="rounded-md border border-line bg-panel p-4">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
        Shortfall at {when}
      </p>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-display text-2xl font-extrabold tabular-nums text-fg">
          <span className="text-muted">{fmt(uB)}</span>
          <span className="px-1.5 text-base font-normal text-faint"> to </span>
          <span className={uA > 0.5 ? "text-danger" : "text-fg"}>{fmt(uA)}</span>
        </span>
        <span className="text-sm font-semibold text-muted">MW</span>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${
            delta < -0.5
              ? "bg-ok/10 text-ok"
              : delta > 0.5
              ? "bg-danger/10 text-danger"
              : "bg-elevated text-faint"
          }`}
        >
          {Math.abs(delta) < 0.5
            ? "no change"
            : `${delta < 0 ? "\u2212" : "+"}${fmt(cut)} MW (${Math.abs(pct).toFixed(0)}%)`}
        </span>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-fg">{sentence}</p>

      {/* One bar, not two: the full height is the shortfall before the change,
          the red part is what is still unserved after it, the green part is
          the slice this change removed. Green never stands for a remainder. */}
      <div className="mt-3">
        <div className="flex h-4 w-full overflow-hidden rounded bg-line/25">
          <div
            className="h-4 bg-danger/80 transition-all duration-500"
            style={{ width: `${(uA / scale) * 100}%` }}
            title={`${fmt(uA)} MW still unserved`}
          />
          {delta < -0.5 && (
            <div
              className="h-4 bg-ok/80 transition-all duration-500"
              style={{ width: `${(cut / scale) * 100}%` }}
              title={`${fmt(cut)} MW of shortfall removed`}
            />
          )}
        </div>
        <div className="mt-1.5 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[11px]">
          <span className="tabular-nums text-danger">
            <span className="mr-1 inline-block h-2 w-2 rounded-sm bg-danger/80 align-middle" />
            {fmt(uA)} MW still short
          </span>
          {delta < -0.5 ? (
            <span className="tabular-nums font-semibold text-ok">
              <span className="mr-1 inline-block h-2 w-2 rounded-sm bg-ok/80 align-middle" />
              {fmt(cut)} MW removed
            </span>
          ) : delta > 0.5 ? (
            <span className="tabular-nums font-semibold text-danger">
              +{fmt(cut)} MW added to the shortfall
            </span>
          ) : (
            <span className="text-faint">no change</span>
          )}
          <span className="text-faint">was {fmt(uB)} MW</span>
        </div>
      </div>
      {isSolar && batteryWouldCut != null && (
        <div className="mt-3 rounded-lg border border-amber/40 bg-amber/[0.06] px-3 py-2.5">
          <p className="text-xs font-semibold text-amber">
            Why solar barely changes the evening shortfall
          </p>
          <p className="mt-1 text-[11px] leading-snug text-muted">
            Panels are dark at 23:00 and cannot shift daytime energy into
            the evening. {fmt(cap)} MW of solar cuts the evening
            shortfall by {fmt(Math.abs(delta))} MW; a battery of the same
            size would cut it by up to {fmt(batteryWouldCut)} MW. The
            battery tool runs that comparison.
          </p>
        </div>
      )}
    </div>
  );
}

/* ── How cuts are shared: hours of darkness per DISCO ─────────────────── */

function LoadSheddingCard({
  ls,
  mode,
  onMode,
}: {
  ls: LoadSheddingBlock;
  mode: ShedMode;
  onMode?: (m: ShedMode) => void;
}) {
  const m = ls.modes[mode];
  if (!m) return null;
  const rows = m.discos.filter((d) => d.hours_per_day > 0.005);
  const maxH = Math.max(...rows.map((d) => d.hours_per_day), 0.01);
  const lb = ls.modes.loss_based.unpaid_avoided_rs_mn_day;
  const eq = ls.modes.equal.unpaid_avoided_rs_mn_day;
  return (
    <div className="rounded-md border border-line bg-panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
          How cuts are shared · hours without power per day
        </p>
        <div className="flex gap-1">
          {SHED_MODES.map((s) => (
            <button
              key={s.id}
              onClick={() => onMode?.(s.id)}
              aria-pressed={mode === s.id}
              className={`rounded-full border px-2 py-0.5 text-[11px] transition-colors ${
                mode === s.id
                  ? "border-amber bg-amber/10 font-semibold text-fg"
                  : "border-line text-muted hover:bg-elevated"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-2.5 space-y-2">
        {rows.map((d) => (
          <div key={d.disco} className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-[11px] font-semibold text-fg">
              {d.disco}
            </span>
            <div className="h-3.5 flex-1 overflow-hidden rounded bg-line/25">
              <div
                className="h-3.5 bg-danger/80"
                style={{ width: `${(d.hours_per_day / maxH) * 100}%` }}
              />
            </div>
            <span className="w-20 shrink-0 whitespace-nowrap text-right text-[11px] tabular-nums text-danger">
              {d.hours_per_day.toFixed(d.hours_per_day >= 10 ? 1 : 2)} h/day
            </span>
            <span className="w-24 shrink-0 whitespace-nowrap text-right text-[11px] tabular-nums text-muted">
              {fmt(d.unserved_mwh)} MWh
            </span>
          </div>
        ))}
        {rows.length === 0 && (
          <p className="text-[11px] text-muted">
            No company is shed under this rule at this shortfall.
          </p>
        )}
      </div>
      <p className="mt-2.5 text-[11px] leading-snug text-fg">
        Loss-based sharing avoids supplying about{" "}
        <span className="font-semibold tabular-nums">Rs {fmt(lb)} million</span>{" "}
        a day of electricity that would never be paid for; equal hours avoids
        Rs {fmt(eq)} million. Difference: about Rs{" "}
        {fmt(ls.rs_saved_loss_based_vs_equal_mn_day)} million a day.
      </p>
      <p className="mt-1.5 text-[10px] leading-snug text-faint">
        Average hours per day a customer goes without power, from the
        peak-day hourly simulation. AT&C (wire losses plus unpaid bills,
        system average {ls.atc_avg_pct.toFixed(1)}%) mixes FY25 T&D losses
        with FY24 recovery ratios. Money: NEPRA average sale rate Rs{" "}
        {ls.sale_rate.rs_per_kwh}/kWh (derived from SIR 2025 billing,
        estimated) times each company&apos;s AT&C share. {ls.improvement_note}
      </p>
    </div>
  );
}

/* ── DISCO breakdown ─────────────────────────────────────────────────── */

function DiscoBreakdown({ res, mode }: { res: ScenarioResponse; mode: ShedMode }) {
  const base = useBalanceBase();
  const floodCutByDistrict = useFloodCut();
  const losses = useDiscoLosses();
  if (!base) return null;
  const damage = hasDamage(res.actions);
  const floodMw = (res.actions ?? [])
    .filter((a) => a.type === "FLOOD_2022")
    .reduce((s, a) => s + (a.exposed_mw ?? 0), 0);

  /* Per-DISCO flood cut: district flood_cut_mw summed by the district's
     DISCO, scaled so the allocation totals the run's exposed MW. */
  const cutByDisco: Record<string, number> = {};
  if (floodMw > 0 && floodCutByDistrict) {
    const name2disco: Record<string, string> = {};
    for (const d of Object.values(base.districts))
      if (d.disco) name2disco[d.name] = d.disco;
    let sum = 0;
    for (const [n, mw] of Object.entries(floodCutByDistrict)) {
      const disco = name2disco[n];
      if (!disco) continue;
      cutByDisco[disco] = (cutByDisco[disco] ?? 0) + mw;
      sum += mw;
    }
    if (sum > 0)
      for (const k of Object.keys(cutByDisco)) cutByDisco[k] *= floodMw / sum;
  }

  const before = discoUnservedFrom(base, res.provinces_before, losses, mode);
  const after = discoUnservedFrom(base, res.provinces_after, losses, mode);
  const rows = base.discos
    .map((d) => ({
      disco: d.disco,
      before: before[d.disco] ?? 0,
      after: after[d.disco] ?? 0,
      cut: cutByDisco[d.disco] ?? 0,
    }))
    .filter((r) => r.before > 0.5 || r.after > 0.5 || r.cut > 0.5)
    .sort((a, b) => b.after + b.cut - (a.after + a.cut) || b.before - a.before);
  if (rows.length === 0) return null;

  if (damage) {
    /* Damage runs: both numbers are losses, so both are red. They sum to
       the DISCO's MW without power. No green anywhere; companies with no
       losses are not listed, and a column with nothing in it is dropped
       rather than shown as a stack of zeros. */
    const scale = Math.max(...rows.map((r) => r.after + r.cut), 1);
    const showCut = floodMw > 0 && rows.some((r) => r.cut > 0.5);
    const showShort = rows.some((r) => r.after > 0.5);
    return (
      <div className="rounded-md border border-line bg-panel p-4">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
          By distribution company · MW without power
        </p>
        <div className="mt-2.5 space-y-2">
          {rows.map((r) => (
            <div key={r.disco} className="flex items-center gap-2">
              <span className="w-14 shrink-0 text-[11px] font-semibold text-fg">
                {r.disco}
              </span>
              <div className="flex h-3.5 flex-1 overflow-hidden rounded bg-line/25">
                <div
                  className="h-3.5 bg-danger/40"
                  style={{ width: `${(r.cut / scale) * 100}%` }}
                />
                <div
                  className="h-3.5 bg-danger/85"
                  style={{ width: `${(r.after / scale) * 100}%` }}
                />
              </div>
              {showCut && (
                <span className="w-28 shrink-0 whitespace-nowrap text-right text-[11px] tabular-nums text-danger">
                  {r.cut > 0.5 ? `${fmt(r.cut)} MW cut off` : ""}
                </span>
              )}
              {showShort && (
                <span className="w-32 shrink-0 whitespace-nowrap text-right text-[11px] tabular-nums text-danger">
                  {r.after > 0.5 ? `${fmt(r.after)} MW still short` : ""}
                </span>
              )}
            </div>
          ))}
        </div>
        <p className="mt-2 text-[10px] text-faint">
          {showCut && showShort
            ? "MW cut off by floods (lighter red) plus MW still short (darker red) add up to each company's MW without power. Derived allocation."
            : showCut
            ? "MW cut off by floods. No company is left short at this hour. Derived allocation."
            : "Red: MW still short. Derived allocation."}
        </p>
      </div>
    );
  }

  const scale = Math.max(...rows.map((r) => Math.max(r.before, r.after)), 1);
  return (
    <div className="rounded-md border border-line bg-panel p-4">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
        By distribution company · MW still short after this change
      </p>
      <div className="mt-2.5 space-y-2">
        {rows.map((r) => {
          const d = r.after - r.before;
          return (
            <div key={r.disco} className="flex items-center gap-2">
              <span className="w-14 shrink-0 text-[11px] font-semibold text-fg">
                {r.disco}
              </span>
              {/* red = still short, green = the slice this change removed */}
              <div className="flex h-3.5 flex-1 overflow-hidden rounded bg-line/25">
                <div
                  className="h-3.5 bg-danger/80"
                  style={{ width: `${(r.after / scale) * 100}%` }}
                />
                {d < -0.5 && (
                  <div
                    className="h-3.5 bg-ok/80"
                    style={{ width: `${(Math.abs(d) / scale) * 100}%` }}
                  />
                )}
              </div>
              <span
                className={`w-20 shrink-0 text-right text-[11px] tabular-nums ${shortfallClass(r.after)}`}
              >
                {fmt(r.after)} MW short
              </span>
              <span
                className={`w-16 shrink-0 text-right text-[11px] tabular-nums ${deltaClass(-d)}`}
              >
                {Math.abs(d) < 0.5 ? "·" : d < 0 ? `−${fmt(Math.abs(d))}` : `+${fmt(d)}`}
              </span>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[10px] text-faint">
        Red: shortfall that remains. Green: the reduction. Derived allocation.
      </p>
    </div>
  );
}

/* ── District impact lists ───────────────────────────────────────────── */

function DistrictImpact({ res, mode }: { res: ScenarioResponse; mode: ShedMode }) {
  const base = useBalanceBase();
  const floodCutByDistrict = useFloodCut();
  const losses = useDiscoLosses();
  if (!base) return null;
  const damage = hasDamage(res.actions);
  const floodMw = (res.actions ?? [])
    .filter((a) => a.type === "FLOOD_2022")
    .reduce((s, a) => s + (a.exposed_mw ?? 0), 0);
  const before = districtAlloc(
    base,
    discoUnservedFrom(base, res.provinces_before, losses, mode)
  );
  const afterMap = Object.fromEntries(
    districtAlloc(
      base, discoUnservedFrom(base, res.provinces_after, losses, mode)
    ).map((d) => [d.pcode, d])
  );
  const joined = before.map((b) => ({
    ...b,
    after: afterMap[b.pcode]?.mw ?? 0,
    delta: b.mw - (afterMap[b.pcode]?.mw ?? 0),
  }));
  const benefit = joined
    .filter((d) => d.delta > 0.5)
    .sort((a, b) => b.delta - a.delta)
    .slice(0, 8);
  const still = joined
    .filter((d) => d.after > 0.5)
    .sort((a, b) => b.after - a.after)
    .slice(0, 8);

  if (damage) {
    /* Damage runs: nobody benefits, so there is no green list. Floods get
       a red "cut off" list instead; drought and heat show only what is
       still short. Scaled so the district cuts total the run's exposed MW. */
    let cutList: { name: string; mw: number }[] = [];
    if (floodMw > 0 && floodCutByDistrict) {
      const all = Object.entries(floodCutByDistrict);
      const sum = all.reduce((s, [, mw]) => s + mw, 0);
      cutList = all
        .map(([name, mw]) => ({ name, mw: sum > 0 ? (mw * floodMw) / sum : mw }))
        .sort((a, b) => b.mw - a.mw)
        .slice(0, 8);
    }
    if (cutList.length === 0 && still.length === 0) return null;
    return (
      <div className={`grid gap-3 ${cutList.length ? "sm:grid-cols-2" : ""}`}>
        {cutList.length > 0 && (
          <div className="rounded-md border border-line bg-panel p-4">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-danger">
              Cut off by floods · worst districts
            </p>
            <ul className="mt-2 space-y-1">
              {cutList.map((d, i) => (
                <li
                  key={d.name}
                  className="flex justify-between gap-2 text-[11px] tabular-nums"
                >
                  <span className="truncate text-fg">
                    {i + 1}. {d.name}
                  </span>
                  <span className="whitespace-nowrap font-semibold text-danger">
                    {fmt(d.mw)} MW
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="rounded-md border border-line bg-panel p-4">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-danger">
            Still in shortfall
          </p>
          {still.length ? (
            <ul className="mt-2 space-y-1">
              {still.map((d, i) => (
                <li
                  key={d.pcode}
                  className="flex justify-between gap-2 text-[11px] tabular-nums"
                >
                  <span className="truncate text-fg">
                    {i + 1}. {d.name}
                    <span className="text-faint"> · {d.disco}</span>
                  </span>
                  <span className="whitespace-nowrap font-semibold text-danger">
                    {fmt(d.after)} MW
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[11px] text-muted">
              No district is in supply shortfall at this hour. The damage
              above is disconnection, not generation.
            </p>
          )}
        </div>
      </div>
    );
  }

  if (benefit.length === 0 && still.length === 0) return null;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-md border border-line bg-panel p-4">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-ok">
          Districts that benefit most
        </p>
        {benefit.length ? (
          <ul className="mt-2 space-y-1">
            {benefit.map((d, i) => (
              <li
                key={d.pcode}
                className="flex justify-between gap-2 text-[11px] tabular-nums"
              >
                <span className="truncate text-fg">
                  {i + 1}. {d.name}
                  <span className="text-faint"> · {d.disco}</span>
                </span>
                <span className="whitespace-nowrap font-semibold text-ok">
                  −{fmt(d.delta)} MW
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-[11px] text-muted">
            No district sees a shortfall reduction from this change.
          </p>
        )}
      </div>
      <div className="rounded-md border border-line bg-panel p-4">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-danger">
          Still in shortfall after this change
        </p>
        {still.length ? (
          <ul className="mt-2 space-y-1">
            {still.map((d, i) => (
              <li
                key={d.pcode}
                className="flex justify-between gap-2 text-[11px] tabular-nums"
              >
                <span className="truncate text-fg">
                  {i + 1}. {d.name}
                  <span className="text-faint"> · {d.disco}</span>
                </span>
                <span className="whitespace-nowrap font-semibold text-danger">
                  {fmt(d.after)} MW
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-[11px] text-muted">
            No district remains in shortfall. The evening gap is closed.
          </p>
        )}
      </div>
    </div>
  );
}
