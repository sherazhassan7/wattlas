import type { Metadata } from "next";
import { Database, GitBranch, Brain, AlertTriangle } from "lucide-react";
import { Reveal } from "@/components/reveal";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = {
  title: "Methodology",
  description:
    "How Wattlas builds Pakistan's grid model — data sources, network topology, the demand-forecasting model, and how every value is labelled.",
};

const SOURCES = [
  ["NTDC GIS network KMZ (permissioned, via ISMO)", "Sep 2024", "220/500 kV grid stations + tower-level routes", "Primary transmission geometry — the map layer"],
  ["NTDC PSS/E case SP-2025-Normal (permissioned, via ISMO)", "2025", "Full electrical model: buses, ratings, transformers", "Measured thermal ratings, station attributes, corridor cut-set capacities — aggregates only, raw case not redistributed"],
  ["NPCC hourly system demand (permissioned, via ISMO)", "2015–2025", "87,672 hourly national load rows", "Primary Pakistani demand signal — temperature-demand response, demand reference"],
  ["LUMS REWDP weather (6 cities)", "2023–2024", "Hourly temperature and weather", "Demand-weighted national temperature for the temperature-demand regression"],
  ["NTDC DISCO MTLF 2026–35 (permissioned, via ISMO)", "2026", "DISCO-wise peak MW forecasts", "Real DISCO demand — integration in progress"],
  ["OSM 2026 (Overpass)", "Jun 2026", "Full network", "Engine graph topology — legacy map layer since the NTDC GIS integration"],
  ["OpenGridPK", "May 2026", "OSM + cleanup", "Substation centroids + plants"],
  ["gridfinder (Arderne et al., Zenodo 3538890)", "2019", "Predicted MV lines", "Visual density layer only — not in balance/scenarios"],
  ["PTGM (Nisar et al.)", "2015", "40-node model", "Provincial demand-share weights (population proxy, estimated)"],
  ["World Bank", "2017", "OSM extract", "Evaluated · not used"],
];

const LABELS = [
  {
    tag: "Measured",
    color: "text-ok",
    body: "Directly observed or recorded — plant locations, line voltages, network topology from open data.",
  },
  {
    tag: "Derived",
    color: "text-flow",
    body: "Computed from measured inputs — e.g. line lengths, plant-to-node snapping, backbone connectivity.",
  },
  {
    tag: "Synthetic",
    color: "text-warn",
    body: "Generated from proxy patterns — Pakistan demand profiles shaped from South-Asian load patterns.",
  },
  {
    tag: "Forecast",
    color: "text-amber",
    body: "Model predictions with uncertainty — future demand from the trained forecasting model.",
  },
];

const LIMITATIONS = [
  "The OSM-derived engine graph remains 21.3% fragmented (Balochistan 66 kV, AJK/GB run-of-river hydro, parts of KPK). The permissioned NTDC GIS layer has since closed this gap for the map (99.5% backbone at 220/500 kV); rebuilding the engine graph on NTDC routes is future work.",
  "38 plants snap more than 5 km from any mapped line — mostly micro-hydro in Gilgit-Baltistan and upper KPK.",
  "Capacity figures are installed nameplate capacity, not available or dispatched capacity; seasonal derating is not yet modelled.",
  "Demand data covers historical system load, not disaggregated by substation; spatial allocation uses a nearest-neighbour proxy.",
  "The estimated MV distribution layer (gridfinder) has ~75% global accuracy and the dataset explicitly flags Pakistan as a weak case due to limited ground-truth validation. It is shown for spatial density intuition only and is excluded from every balance and scenario calculation.",
];

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="panel p-5">
      <div className="tabular-nums text-2xl font-medium text-fg">{value}</div>
      <p className="mt-1 text-sm text-muted">{label}</p>
    </div>
  );
}

export default function MethodologyPage() {
  return (
    <>
      <PageHeader
        eyebrow="Methodology"
        title="Built on open data — with the uncertainty made visible."
      >
        Accuracy matters more than speed. Wattlas never fabricates grid
        topology, capacities or demand figures. Every value carries a label so
        you always know what you are looking at.
      </PageHeader>

      <div className="container-wide py-16 lg:py-24">
      {/* How we label data */}
      <section>
        <Reveal>
          <h2 className="font-display text-2xl font-bold tracking-tight text-fg">
            How we label every value
          </h2>
        </Reveal>
        <div className="mt-6 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
          {LABELS.map((l, i) => (
            <Reveal key={l.tag} delay={(i % 4) * 0.05}>
              <div className="h-full bg-panel p-6">
                <span className={`tabular-nums text-xs uppercase tracking-wider ${l.color}`}>
                  {l.tag}
                </span>
                <p className="mt-3 text-sm leading-relaxed text-muted">{l.body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Data sources */}
      <section className="mt-16">
        <Reveal>
          <h2 className="flex items-center gap-2 font-display text-2xl font-bold tracking-tight text-fg">
            <Database className="h-5 w-5 text-amber" strokeWidth={1.75} />
            Data sources evaluated
          </h2>
        </Reveal>
        <Reveal>
          <div className="panel mt-6 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line text-faint">
                  <th className="px-5 py-3 tabular-nums text-xs font-normal uppercase tracking-wider">
                    Source
                  </th>
                  <th className="px-5 py-3 tabular-nums text-xs font-normal uppercase tracking-wider">
                    Vintage
                  </th>
                  <th className="px-5 py-3 tabular-nums text-xs font-normal uppercase tracking-wider">
                    Type
                  </th>
                  <th className="px-5 py-3 tabular-nums text-xs font-normal uppercase tracking-wider">
                    Used for
                  </th>
                </tr>
              </thead>
              <tbody>
                {SOURCES.map((row) => (
                  <tr key={row[0]} className="border-b border-line/50 last:border-0">
                    <td className="px-5 py-3 font-medium text-fg">{row[0]}</td>
                    <td className="px-5 py-3 text-muted">{row[1]}</td>
                    <td className="px-5 py-3 text-muted">{row[2]}</td>
                    <td className="px-5 py-3 text-muted">{row[3]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Reveal>
      </section>

      {/* Topology */}
      <section className="mt-16">
        <Reveal>
          <h2 className="flex items-center gap-2 font-display text-2xl font-bold tracking-tight text-fg">
            <GitBranch className="h-5 w-5 text-amber" strokeWidth={1.75} />
            Network topology
          </h2>
          <p className="mt-3 max-w-2xl text-muted">
            The high-voltage system is modelled as a graph. The NTDC GIS layer
            (primary transmission geometry) carries 99.5% of existing route-km
            in one connected backbone; the OSM-derived engine graph (500 m
            substation snap) reaches 78.7% and is kept as the legacy layer.
          </p>
        </Reveal>
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Reveal><Stat value="3,887" label="Network nodes" /></Reveal>
          <Reveal delay={0.05}><Stat value="3,924" label="Transmission edges" /></Reveal>
          <Reveal delay={0.1}><Stat value="99.5%" label="km in one backbone — NTDC GIS" /></Reveal>
          <Reveal delay={0.15}><Stat value="231" label="Plants mapped" /></Reveal>
        </div>
      </section>

      {/* Demand model */}
      <section className="mt-16">
        <Reveal>
          <h2 className="flex items-center gap-2 font-display text-2xl font-bold tracking-tight text-fg">
            <Brain className="h-5 w-5 text-amber" strokeWidth={1.75} />
            Demand forecasting model
          </h2>
        </Reveal>
        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_1fr]">
          <Reveal>
            <div className="panel p-6">
              <h3 className="font-display text-lg font-semibold text-fg">
                Benchmark winner: LSTM
              </h3>
              <table className="mt-4 w-full text-left text-sm">
                <thead>
                  <tr className="text-faint">
                    <th className="py-2 tabular-nums text-xs font-normal uppercase">Model</th>
                    <th className="py-2 text-right tabular-nums text-xs font-normal uppercase">MAE</th>
                    <th className="py-2 text-right tabular-nums text-xs font-normal uppercase">MAPE</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  <tr className="border-t border-line/50 text-muted">
                    <td className="py-2 font-sans">Naive (−1 week)</td>
                    <td className="py-2 text-right">1,208 MW</td>
                    <td className="py-2 text-right">10.62%</td>
                  </tr>
                  <tr className="border-t border-line/50 text-muted">
                    <td className="py-2 font-sans">Gradient boosting</td>
                    <td className="py-2 text-right">342 MW</td>
                    <td className="py-2 text-right">2.90%</td>
                  </tr>
                  <tr className="border-t border-line/50 text-fg">
                    <td className="py-2 font-sans font-semibold text-amber">LSTM</td>
                    <td className="py-2 text-right">232 MW</td>
                    <td className="py-2 text-right">2.13%</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Reveal>
          <Reveal delay={0.05}>
            <div className="panel border-warn/30 p-6">
              <div className="flex items-center gap-2 text-warn">
                <AlertTriangle className="h-4 w-4" strokeWidth={2} />
                <span className="tabular-nums text-xs uppercase tracking-wider">
                  Transfer caveat
                </span>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                The model is trained on Bangladesh hourly load (2015–2025). It
                transfers to Pakistan as a <strong className="text-fg">labelled
                approximation of demand <em>shape</em></strong> only — daily peak
                timing and weekly seasonality are broadly transferable, but
                absolute MW levels are scaled to Pakistan&apos;s known demand range
                from NTDC/NEPRA before use. It is never presented as measured
                Pakistani demand.
              </p>
            </div>
          </Reveal>
        </div>
      </section>

      {/* Limitations */}
      <section className="mt-16">
        <Reveal>
          <h2 className="font-display text-2xl font-bold tracking-tight text-fg">
            Known limitations
          </h2>
        </Reveal>
        <ul className="mt-6 space-y-3">
          {LIMITATIONS.map((item, i) => (
            <Reveal key={i} delay={(i % 4) * 0.04}>
              <li className="panel flex gap-3 p-5 text-sm leading-relaxed text-muted">
                <span className="mt-0.5 tabular-nums text-amber">{String(i + 1).padStart(2, "0")}</span>
                {item}
              </li>
            </Reveal>
          ))}
        </ul>
      </section>
      </div>
    </>
  );
}
