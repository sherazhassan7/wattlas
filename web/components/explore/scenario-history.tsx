"use client";

import { History, Trash2, MapPin } from "lucide-react";
import { describeAction } from "./scenario-results";
import type { ScenarioResponse } from "@/lib/api";

export interface HistoryEntry {
  id: number;
  at: string; // HH:MM:SS local
  response: ScenarioResponse;
}

/* Compact per-run summary lines - computed from the stored response so the
   card stands on its own after the live result is cleared. */
function systemLine(r: ScenarioResponse) {
  const d = r.system_delta_mw;
  return {
    text: `${Math.round(r.system_before_mw).toLocaleString("en-PK")} → ${Math.round(
      r.system_after_mw
    ).toLocaleString("en-PK")} MW`,
    delta: `${d >= 0 ? "+" : "−"}${Math.abs(Math.round(d)).toLocaleString("en-PK")} MW`,
    good: d > 0,
    flat: Math.round(d) === 0,
  };
}

function topProvinceDelta(r: ScenarioResponse): string | null {
  const before = new Map(
    r.provinces_before.map((p) => [p.province, p.delivered_balance_mw])
  );
  let best: { prov: string; d: number } | null = null;
  for (const p of r.provinces_after) {
    if (p.province === "SYSTEM") continue;
    const d = p.delivered_balance_mw - (before.get(p.province) ?? 0);
    if (!best || Math.abs(d) > Math.abs(best.d)) best = { prov: p.province, d };
  }
  if (!best || Math.abs(best.d) < 1) return null;
  return `${best.prov} ${best.d >= 0 ? "+" : "−"}${Math.abs(
    Math.round(best.d)
  ).toLocaleString("en-PK")} MW delivered`;
}

function topCorridorDelta(r: ScenarioResponse): string | null {
  if (!r.corridors_before || !r.corridors_after) return null;
  const before = new Map(
    r.corridors_before.map((c) => [c.corridor, c.utilization])
  );
  let best: { name: string; from: number; to: number } | null = null;
  for (const c of r.corridors_after) {
    const b = before.get(c.corridor) ?? 0;
    if (!best || Math.abs(c.utilization - b) > Math.abs(best.to - best.from)) {
      best = { name: c.corridor, from: b, to: c.utilization };
    }
  }
  if (!best || Math.abs(best.to - best.from) < 0.0005) return null;
  return `${best.name.replace("<->", " ↔ ")} ${(best.from * 100).toFixed(1)}% → ${(
    best.to * 100
  ).toFixed(1)}%`;
}

export function ScenarioHistory({
  entries,
  shownId,
  onShow,
  onClear,
}: {
  entries: HistoryEntry[];
  shownId: number | null;
  onShow: (e: HistoryEntry) => void;
  onClear: () => void;
}) {
  if (entries.length === 0) return null;

  return (
    <section className="panel p-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-fg">
          <History className="h-4 w-4 text-amber" strokeWidth={1.75} />
          History
          <span className="text-[11px] font-normal text-faint">
            {entries.length} run{entries.length === 1 ? "" : "s"}
          </span>
        </h2>
        <button
          onClick={onClear}
          className="flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-faint transition-colors hover:bg-elevated hover:text-fg"
          title="Clear history"
        >
          <Trash2 className="h-3 w-3" strokeWidth={1.75} />
          Clear
        </button>
      </div>

      <ul className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1">
        {entries.map((e) => {
          const sys = systemLine(e.response);
          const prov = topProvinceDelta(e.response);
          const corr = topCorridorDelta(e.response);
          const active = e.id === shownId;
          return (
            <li
              key={e.id}
              className={`rounded-lg border px-2.5 py-2 ${
                active ? "border-amber/60 bg-amber/5" : "border-line bg-elevated"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="flex-1 text-[11px] leading-snug text-fg line-clamp-2">
                  {describeAction(e.response.action_desc).sentence}
                </p>
                <span className="shrink-0 text-[10px] tabular-nums text-faint">
                  {e.at}
                </span>
              </div>
              <div className="mt-1 flex items-center gap-2 text-[11px]">
                <span className="pill capitalize">{e.response.scenario.replace("_", " ")}</span>
                <span className="tabular-nums text-muted">{sys.text}</span>
                <span
                  className="font-semibold tabular-nums"
                  style={{
                    color: sys.flat ? undefined : sys.good ? "#2E9E8B" : "#B23A2E",
                  }}
                >
                  {sys.delta}
                </span>
              </div>
              {(prov || corr) && (
                <p className="mt-1 text-[10px] leading-snug text-faint">
                  {prov}
                  {prov && corr ? " · " : ""}
                  {corr}
                </p>
              )}
              <button
                onClick={() => onShow(e)}
                className={`mt-1.5 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider ${
                  active ? "text-amber" : "text-faint hover:text-fg"
                }`}
              >
                <MapPin className="h-3 w-3" strokeWidth={1.75} />
                {active ? "On map" : "Show on map"}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[10px] text-faint">
        In-session only, cleared on reload. Each run stores its full
        before/after result.
      </p>
    </section>
  );
}
