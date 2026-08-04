import type { Metadata } from "next";
import {
  Database,
  Moon,
  GitBranch,
  Brain,
  AlertTriangle,
  Gauge,
  Sigma,
  FlaskConical,
  TrendingUp,
} from "lucide-react";
import { Reveal } from "@/components/reveal";
import { PageHeader } from "@/components/page-header";
import { PageCaveat } from "@/components/page-caveat";
import { LogoMark } from "@/components/logo";

export const metadata: Metadata = {
  title: "Methodology",
  description:
    "How Wattlas builds Pakistan's grid model: the data sources, the network topology, the demand model, and how we label every value.",
};

const SOURCES = [
  ["NTDC GIS network KMZ (permissioned, via ISMO)", "Sep 2024", "220/500 kV grid stations + tower-level routes", "Primary transmission geometry, the map layer"],
  ["NTDC PSS/E case SP-2025-Normal (permissioned, via ISMO)", "2025", "Full electrical model: buses, ratings, transformers", "Measured thermal ratings, station attributes, corridor cut-set capacities. Aggregates only, the raw case is not redistributed"],
  ["NPCC hourly system demand (permissioned, via ISMO)", "2015–2025", "87,672 hourly national load rows", "Primary Pakistani demand signal: temperature response, the FY25 peak anchor, the forecaster target"],
  ["LUMS REWDP weather (6 cities)", "2023–2024", "Hourly temperature and weather", "Demand-weighted national temperature for the temperature-demand regression"],
  ["NTDC DISCO MTLF 2026–35 (permissioned, via ISMO)", "2026", "DISCO-wise peak MW forecasts", "DISCO peaks, per-station forecasts, the 11-year district demand series and the DISCO balance"],
  ["OSM 2026 (Overpass)", "Jun 2026", "Full network", "Engine graph topology; legacy map layer since the NTDC GIS integration"],
  ["OpenGridPK", "May 2026", "OSM + cleanup", "Substation centroids + plants"],
  ["gridfinder (Arderne et al., Zenodo 3538890)", "2019", "Predicted MV lines", "Visual density layer only, not in balance/scenarios"],
  ["PTGM (Nisar et al.)", "2015", "40-node model", "Provincial demand-share weights (population proxy, estimated)"],
  ["World Bank", "2017", "OSM extract", "Evaluated · not used"],
];

const LABELS = [
  {
    tag: "Measured",
    color: "text-ok",
    bar: "bg-ok",
    icon: Gauge,
    body: "Something we can point to in a source dataset: where a plant sits, a line's voltage, a rating in the NTDC case, how the network connects.",
  },
  {
    tag: "Derived",
    color: "text-flow",
    bar: "bg-flow",
    icon: Sigma,
    body: "Worked out from measured inputs, like line lengths, plant-to-node snapping, or which parts hang together as one backbone.",
  },
  {
    tag: "Synthetic",
    color: "text-warn",
    bar: "bg-warn",
    icon: FlaskConical,
    body: "Built from a stated proxy where the real figure is missing, like the census-share split of K-Electric's load across Karachi districts.",
  },
  {
    tag: "Forecast",
    color: "text-amber",
    bar: "bg-amber",
    icon: TrendingUp,
    body: "A model's best guess at future demand, with the uncertainty that comes with it.",
  },
];

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <div className="tabular-nums text-3xl font-semibold text-fg">{value}</div>
      <p className="mt-1 text-sm text-muted">{label}</p>
    </div>
  );
}

export default function MethodologyPage() {
  return (
    <>
      <PageHeader
        eyebrow="Methodology"
        title="Built on open and permissioned data, with the gaps left showing"
      >
        Wattlas doesn&apos;t invent grid topology, capacities or demand
        figures. Every value carries a label so you know whether you are
        looking at something measured or something estimated.
      </PageHeader>

      <div className="container-wide py-16 lg:py-24">
      {/* Data sources */}
      <section>
        <Reveal>
          <h2 className="flex items-center gap-2 font-display text-2xl font-bold tracking-tight text-fg">
            <Database className="h-5 w-5 text-amber" strokeWidth={1.75} />
            Data sources
          </h2>
        </Reveal>
        <Reveal>
          <div className="mt-6 overflow-x-auto rounded-xl border border-line bg-panel">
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

      {/* How we label data */}
      <section className="mt-16">
        <Reveal>
          <h2 className="font-display text-2xl font-bold tracking-tight text-fg">
            How we label every value
          </h2>
        </Reveal>
        <div className="mt-8 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {LABELS.map((l, i) => (
            <Reveal key={l.tag} delay={(i % 4) * 0.05}>
              <div>
                <span className={`block h-1 w-9 rounded-full ${l.bar}`} />
                <l.icon className={`mt-4 h-8 w-8 ${l.color}`} strokeWidth={1.75} />
                <span className={`mt-3 block text-xs font-semibold uppercase tracking-wider ${l.color}`}>
                  {l.tag}
                </span>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{l.body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Topology */}
      <section className="mt-16">
        <Reveal>
          <h2 className="flex items-center gap-2 font-display text-2xl font-bold tracking-tight text-fg">
            <GitBranch className="h-5 w-5 text-amber" strokeWidth={1.75} />
            Network topology
          </h2>
          <p className="mt-3 max-w-2xl text-muted">
            We model the high-voltage system as a graph. The NTDC GIS layer,
            the primary transmission geometry, carries 99.5% of existing
            route-km in one connected backbone; the OSM-derived engine graph
            (500 m substation snap) reaches 78.7% and stays on as the legacy
            layer.
          </p>
        </Reveal>
        <div className="mt-8 grid grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-4">
          <Reveal><Stat value="3,887" label="Network nodes" /></Reveal>
          <Reveal delay={0.05}><Stat value="3,924" label="Transmission edges" /></Reveal>
          <Reveal delay={0.1}><Stat value="99.5%" label="km in one backbone (NTDC GIS)" /></Reveal>
          <Reveal delay={0.15}><Stat value="231" label="Plants mapped" /></Reveal>
        </div>
      </section>

      {/* Demand model */}
      <section className="mt-16">
        <Reveal>
          <h2 className="flex items-center gap-2 font-display text-2xl font-bold tracking-tight text-fg">
            <Brain className="h-5 w-5 text-amber" strokeWidth={1.75} />
            Demand model
          </h2>
        </Reveal>
        <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_1fr]">
          <Reveal>
            <div>
              <h3 className="font-display text-lg font-semibold text-fg">
                Forecaster: gradient-boosted quantiles on Pakistani demand
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                The demand forecaster trains on the measured NPCC hourly
                series with weather and calendar features. On a held-out
                autumn 2024 test window it lands 2.85% MAPE overall and
                1.31% on the 50 highest-demand hours. Its 80% uncertainty
                band is conformally calibrated and covers 85.2% of test
                hours, a check we run rather than assume.
              </p>
              <table className="mt-4 w-full text-left text-sm">
                <thead>
                  <tr className="text-faint">
                    <th className="py-2 tabular-nums text-xs font-normal uppercase">Metric</th>
                    <th className="py-2 text-right tabular-nums text-xs font-normal uppercase">Value</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  <tr className="border-t border-line/50 text-muted">
                    <td className="py-2 font-sans">Test MAPE (Sep&ndash;Nov 2024)</td>
                    <td className="py-2 text-right">2.85%</td>
                  </tr>
                  <tr className="border-t border-line/50 text-fg">
                    <td className="py-2 font-sans font-semibold text-amber">Top-50 demand hours</td>
                    <td className="py-2 text-right">1.31%</td>
                  </tr>
                  <tr className="border-t border-line/50 text-muted">
                    <td className="py-2 font-sans">80% band coverage</td>
                    <td className="py-2 text-right">85.2%</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Reveal>
          <Reveal delay={0.05}>
            <div className="border-l-2 border-warn/60 pl-5">
              <div className="flex items-center gap-2 text-warn">
                <AlertTriangle className="h-4 w-4" strokeWidth={2} />
                <span className="tabular-nums text-xs uppercase tracking-wider">
                  Scope caveat
                </span>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                A second, lag-free model drives the temperature slider and
                the peak-day simulator: it predicts from weather and
                calendar alone, anchored to the measured 29,201 MW FY25
                evening peak. Past 33&deg;C its response is a linear
                377 MW/&deg;C extrapolation with a widening band, and the
                interface says so wherever it applies. The demand series
                ends Jun-2025, so nothing on the site is a live feed. An
                earlier Bangladesh-proxy shape model has been retired.
              </p>
            </div>
          </Reveal>
        </div>
      </section>

      {/* The evening peak — the project's central finding, stated once */}
      <section className="mt-16">
        <Reveal>
          <h2 className="flex items-center gap-2 font-display text-2xl font-bold tracking-tight text-fg">
            <Moon className="h-5 w-5 text-amber" strokeWidth={1.75} />
            The evening peak, and why nothing offsets it
          </h2>
          {/* The prose keeps its reading measure; the mark fills the empty
              right-hand column on wide screens instead of leaving a void. */}
          <div className="mt-4 gap-10 lg:grid lg:grid-cols-[minmax(0,42rem)_1fr]">
          <div className="space-y-4 text-muted">
            <p>
              Pakistan&apos;s demand now peaks at 23:00, when solar output is
              zero. That zero is measured: grid solar produced 0 MW in every
              one of FY25&apos;s ten highest-demand hours. The 1,673 MW
              evening gap the engine computes is therefore real and
              unoffset, because nothing on the grid stores daytime energy
              for the evening.
            </p>
            <p>
              Batteries are booming, but behind the meter. Cumulative
              lithium-ion battery imports reached roughly 7.6 GWh by
              end-2025, 4.6 GWh of that in 2025 alone, driven by net
              billing. Those batteries sit in homes and businesses, serve
              their owners&apos; own loads, and are invisible to the grid
              operator. Operational utility-scale grid storage is
              essentially zero; the largest battery in the country is a
              ~20.7 MW captive unit at Lucky Cement&apos;s solar plant,
              serving the factory rather than the grid.
            </p>
            <p>
              Grid-scale storage exists so far only as plans. The
              government is planning large battery systems to stabilise
              the grid, including an ADB-backed ~1,000 MW / 2,000 MWh
              project in the IGCEP 2025-2035 pipeline. The tool reaches
              the same conclusion from the data: solar cannot move the
              23:00 number, and storage or firm capacity can. The
              add-battery scenario in the console shows the effect.
            </p>
          </div>
            <div
              aria-hidden="true"
              className="hidden items-center justify-center lg:flex"
            >
              <LogoMark size={220} className="opacity-[0.07]" />
            </div>
          </div>
        </Reveal>
      </section>

      {/* Limitations — the two that matter, stated here and only here */}
      <section className="mt-16">
        <Reveal>
          <h2 className="flex items-center gap-2 font-display text-2xl font-bold tracking-tight text-fg">
            <AlertTriangle className="h-5 w-5 text-amber" strokeWidth={1.75} />
            Limitations
          </h2>
        </Reveal>
        <Reveal>
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-line bg-panel p-5">
              <p className="font-display text-base font-semibold text-fg">
                Sub-national demand is split by population
              </p>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                The national demand total is measured, but its split across
                provinces and DISCOs rests on population-based weights
                (PTGM 2015) reconciled against DISCO planning peaks.
                Provincial, DISCO and district figures are therefore
                indicative rather than metered values.
              </p>
            </div>
            <div className="rounded-xl border border-line bg-panel p-5">
              <p className="font-display text-base font-semibold text-fg">
                Energy balance, not power flow
              </p>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                The engine is a zonal energy balance: it asks whether enough
                power exists and can reach each zone within measured corridor
                capacities. It does not solve AC power flow, so line-level
                loading, voltage and stability are outside what it can say.
              </p>
            </div>
          </div>
        </Reveal>
      </section>

      </div>

      <PageCaveat>
        A handful of remote hydro plants sit off the mapped network, and
        capacity figures are nameplate rather than what&apos;s actually running.
        The estimated distribution layer is there for visual density only and
        never feeds a balance or scenario number.
      </PageCaveat>
    </>
  );
}
