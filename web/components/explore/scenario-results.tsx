"use client";

import { useEffect, useState } from "react";
import { X, AlertTriangle, Info, ChevronRight } from "lucide-react";
import type { BatteryBlock, ScenarioResponse, ProvinceRow } from "@/lib/api";

// ── Number formatting ─────────────────────────────────────────────────────────

function fmt(n: number | null | undefined, opts?: { sign?: boolean; decimals?: number }): string {
  if (n == null) return "—";
  const d = opts?.decimals ?? 0;
  const abs = Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
  if (opts?.sign) return (n >= 0 ? "+" : "−") + abs;
  return n < 0 ? "−" + abs : abs;
}

// ── Balance colour helper ─────────────────────────────────────────────────────

function balClass(n: number | null | undefined): string {
  if (n == null) return "text-muted";
  return n >= 0 ? "text-ok" : "text-danger";
}

function deltaClass(n: number | null | undefined): string {
  if (n == null) return "text-muted";
  if (n > 0.5)  return "text-ok font-semibold";
  if (n < -0.5) return "text-danger font-semibold";
  return "text-faint";
}

// ── System KPI strip ──────────────────────────────────────────────────────────

function KpiStrip({ res }: { res: ScenarioResponse }) {
  return (
    <div className="grid grid-cols-3 gap-3">
      <div className="panel p-3">
        <p className="text-[10px] uppercase tracking-wider text-faint">Before</p>
        <p className={`mt-1 font-display text-lg font-semibold tabular-nums ${balClass(res.system_before_mw)}`}>
          {fmt(res.system_before_mw, { sign: true })} MW
        </p>
        <p className="text-[10px] text-faint">supply − demand</p>
      </div>
      <div className="panel p-3">
        <p className="text-[10px] uppercase tracking-wider text-faint">After</p>
        <p className={`mt-1 font-display text-lg font-semibold tabular-nums ${balClass(res.system_after_mw)}`}>
          {fmt(res.system_after_mw, { sign: true })} MW
        </p>
        <p className="text-[10px] text-faint">supply − demand</p>
      </div>
      <div className="panel p-3">
        <p className="text-[10px] uppercase tracking-wider text-faint">Change</p>
        <p className={`mt-1 font-display text-lg font-semibold tabular-nums ${deltaClass(res.system_delta_mw)}`}>
          {fmt(res.system_delta_mw, { sign: true })} MW
        </p>
        <p className="text-[10px] text-faint">net change</p>
      </div>
    </div>
  );
}

// ── Province table ────────────────────────────────────────────────────────────

const TH = "px-2 py-1.5 text-left text-[10px] font-semibold uppercase tracking-wider text-faint whitespace-nowrap";
const TD = "px-2 py-1.5 text-xs tabular-nums whitespace-nowrap";

function ProvinceTable({
  before,
  after,
}: {
  before: ProvinceRow[];
  after:  ProvinceRow[];
}) {
  const beforeMap = Object.fromEntries(before.map((r) => [r.province, r]));

  return (
    <div className="overflow-x-auto rounded-xl border border-line">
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
                <td className={TD + " text-right " + deltaClass(dLocal)}>
                  {fmt(dLocal, { sign: true })}
                </td>
                <td className={TD + " text-right text-muted"}>
                  {isSystem ? "—" : fmt(a.transfer_mw, { sign: true })}
                </td>
                <td className={TD + " text-right " + balClass(b?.delivered_balance_mw)}>
                  {fmt(b?.delivered_balance_mw, { sign: true })}
                </td>
                <td className={TD + " text-right " + balClass(a.delivered_balance_mw)}>
                  {fmt(a.delivered_balance_mw, { sign: true })}
                </td>
                <td className={TD + " text-right " + deltaClass(dDeliv)}>
                  {fmt(dDeliv, { sign: true })}
                </td>
                <td className="px-2 py-1.5 whitespace-nowrap">
                  <span
                    className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                      a.status === "SURPLUS"
                        ? "bg-ok/10 text-ok"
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
}: {
  before: ProvinceRow[];
  after:  ProvinceRow[];
}) {
  const beforeMap = Object.fromEntries(before.map((r) => [r.province, r]));

  return (
    <div className="overflow-x-auto rounded-xl border border-line">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-line bg-elevated/60">
          <tr>
            <th className={TH}>Province</th>
            <th className={TH + " text-right"}>Power available</th>
            <th className={TH + " text-right"}>Demand</th>
            <th className={TH + " text-right"}>Balance</th>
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
                <td className={TD + " text-right " + balClass(a.delivered_balance_mw)}>
                  {fmt(a.delivered_balance_mw, { sign: true })}
                </td>
                <td className={TD + " text-right " + deltaClass(dDeliv)}>
                  {fmt(dDeliv, { sign: true })}
                </td>
                <td className="px-2 py-1.5 whitespace-nowrap">
                  <span
                    className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                      a.status === "SURPLUS" ? "bg-ok/10 text-ok" : "bg-danger/10 text-danger"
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

// ── Main exported component ───────────────────────────────────────────────────

export function ScenarioResults({
  result,
  error,
  onClear,
}: {
  result: ScenarioResponse | null;
  error:  string | null;
  onClear: () => void;
}) {
  if (!result && !error) return null;

  return (
    <div className="mt-4 space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow">Scenario result</p>
          {result && (
            <p className="mt-0.5 text-[11px] text-faint font-mono">
              {result.action_desc}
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
        <div className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-3">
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
            <span className="pill">{result.scenario}</span>
            {result.temperature_c != null && (
              <span className="pill">{result.temperature_c}°C</span>
            )}
            {result.temp_delta_mw != null && (
              <span className="pill text-warn">
                {result.temp_delta_mw > 0 ? "+" : ""}
                {result.temp_delta_mw.toLocaleString()} MW (temp adj.)
              </span>
            )}
          </div>

          {/* Warnings */}
          {result.warnings.length > 0 && (
            <div className="space-y-1.5">
              {result.warnings.map((w, i) => (
                <div
                  key={i}
                  className="flex items-start gap-2 rounded-lg border border-warn/30 bg-warn/5 px-3 py-2"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" strokeWidth={2} />
                  <p className="text-xs text-warn">{w}</p>
                </div>
              ))}
            </div>
          )}

          {/* National balance */}
          <div>
            <p className="mb-2 text-xs font-semibold text-fg">National supply vs demand</p>
            <KpiStrip res={result} />
          </div>

          {/* Narrative — verbatim from engine */}
          <div className="rounded-xl border border-line bg-elevated/60 px-4 py-3">
            <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-faint">
              <Info className="h-3.5 w-3.5" />
              What this means
            </div>
            <p className="mt-2 text-sm leading-relaxed text-fg">{result.narrative}</p>
          </div>

          {/* Battery evening-window analysis — ADD_BATTERY only */}
          {result.battery && (
            <BatteryPanel
              b={result.battery}
              provincesAfter={result.provinces_after}
            />
          )}

          {/* Temperature label — verbatim, only if present */}
          {result.temp_label && (
            <div className="rounded-xl border border-warn/25 bg-warn/5 px-4 py-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-warn">
                Temperature effect (estimate)
              </p>
              <p className="mt-1.5 text-xs italic leading-relaxed text-warn/80">
                {result.temp_label}
              </p>
            </div>
          )}

          {/* Province table — plain by default, full breakdown on demand */}
          <div>
            <p className="mb-2 text-xs font-semibold text-fg">Province by province</p>
            <SimpleProvinceTable
              before={result.provinces_before}
              after={result.provinces_after}
            />
            <details className="group/full mt-2">
              <summary className="flex cursor-pointer list-none items-center gap-1 text-[11px] font-medium text-amber hover:underline">
                <ChevronRight className="h-3 w-3 transition-transform group-open/full:rotate-90" />
                Show full breakdown
              </summary>
              <div className="mt-2">
                <ProvinceTable
                  before={result.provinces_before}
                  after={result.provinces_after}
                />
              </div>
            </details>
          </div>

          {/* How this was calculated — provenance tucked away */}
          <details className="group/how">
            <summary className="flex cursor-pointer list-none items-center gap-1 text-[11px] font-medium text-muted transition-colors hover:text-fg">
              <ChevronRight className="h-3 w-3 transition-transform group-open/how:rotate-90" />
              How this was calculated
            </summary>
            <div className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-faint">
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

function BatteryPanel({
  b,
  provincesAfter,
}: {
  b: BatteryBlock;
  provincesAfter: ProvinceRow[];
}) {
  const c = b.solar_contrast;
  const maxShort = Math.max(...b.shortfall_before_mw, 1);
  const topDistricts = useTopDistricts(provincesAfter);
  return (
    <div className="space-y-3">
      {/* solar contrast — the thesis in one row */}
      <div className="rounded-xl border border-amber/30 bg-amber/5 px-4 py-3">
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
      <div className="rounded-xl border border-line bg-elevated/60 px-4 py-3">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
          Evening shortfall · {b.window}
        </p>
        <div className="mt-2 flex items-end justify-between gap-1.5">
          {b.hours.map((h, i) => (
            <div key={h} className="flex flex-1 flex-col items-center gap-0.5">
              <span className="text-[9px] tabular-nums text-faint">
                {b.shortfall_before_mw[i] > 0
                  ? Math.round(b.shortfall_before_mw[i]).toLocaleString()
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
        <p className="mt-1.5 text-[10px] italic leading-snug text-faint">{b.label}</p>
      </div>

      {/* which districts carry what remains */}
      {topDistricts.length > 0 && (
        <div className="rounded-xl border border-line bg-elevated/60 px-4 py-3">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-faint">
            Districts carrying the remaining shortfall
          </p>
          <ul className="mt-1.5 space-y-0.5">
            {topDistricts.map((d, i) => (
              <li
                key={d.pcode}
                className="flex justify-between gap-2 text-[11px] tabular-nums"
              >
                <span className="truncate text-fg">
                  {i + 1}. {d.name}
                  <span className="text-faint"> · {d.disco}</span>
                </span>
                <span className="whitespace-nowrap text-muted">
                  {fmt(d.mw)} MW
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-[10px] leading-snug text-faint">
            Modelled allocation: province unserved shared across deficit
            DISCOs, then split by district demand share.
          </p>
        </div>
      )}
    </div>
  );
}

/* ── Which districts carry the remaining shortfall ────────────────────
   MODELLED allocation chain: province unserved (after the action) ->
   deficit DISCOs pro-rata to their base residual deficit (from the
   DISCO balance) -> districts by base-year demand share. */

interface TopDistrict {
  pcode: string;
  name: string;
  disco: string;
  mw: number;
}

function useTopDistricts(provincesAfter: ProvinceRow[]): TopDistrict[] {
  const [rows, setRows] = useState<TopDistrict[]>([]);
  useEffect(() => {
    let live = true;
    Promise.all([
      fetch("/data/disco_balance.json").then((r) => r.json()),
      fetch("/data/district_demand.json").then((r) => r.json()),
    ])
      .then(([bal, dd]) => {
        if (!live) return;
        const provUnserved: Record<string, number> = {};
        for (const p of provincesAfter) {
          if (p.province === "SYSTEM") continue;
          provUnserved[p.province] = Math.max(
            0,
            -(p.delivered_balance_mw ?? 0)
          );
        }
        // deficit shares within each zone, from the base DISCO balance
        const discos = bal.discos as {
          disco: string;
          zone: string;
          demand_2300_mw: number;
          avail_supply_mw: number;
        }[];
        const zoneDeficit: Record<string, number> = {};
        const deficit: Record<string, number> = {};
        for (const d of discos) {
          deficit[d.disco] = Math.max(
            0,
            d.demand_2300_mw - d.avail_supply_mw
          );
          zoneDeficit[d.zone] = (zoneDeficit[d.zone] ?? 0) + deficit[d.disco];
        }
        const discoUnserved: Record<string, number> = {};
        for (const d of discos) {
          const zu = provUnserved[d.zone] ?? 0;
          discoUnserved[d.disco] =
            zoneDeficit[d.zone] > 0
              ? (zu * deficit[d.disco]) / zoneDeficit[d.zone]
              : 0;
        }
        // districts by base-year demand share
        const districts = dd.districts as Record<
          string,
          { name: string; disco: string | null; mw: number[] }
        >;
        const discoBase: Record<string, number> = {};
        for (const d of Object.values(districts)) {
          if (d.disco && d.mw[0] > 0)
            discoBase[d.disco] = (discoBase[d.disco] ?? 0) + d.mw[0];
        }
        const out: TopDistrict[] = [];
        for (const [pcode, d] of Object.entries(districts)) {
          if (!d.disco || d.mw[0] <= 0) continue;
          const mw =
            (discoUnserved[d.disco] ?? 0) * (d.mw[0] / discoBase[d.disco]);
          if (mw > 0.5) out.push({ pcode, name: d.name, disco: d.disco, mw });
        }
        out.sort((a, b) => b.mw - a.mw);
        setRows(out.slice(0, 10));
      })
      .catch(() => setRows([]));
    return () => {
      live = false;
    };
  }, [provincesAfter]);
  return rows;
}
