export const ANALYSIS_HORIZON_YEARS = 25;

export interface CashflowScenario {
  readonly upfrontPkr: number;
  readonly year1BenefitPkr: number;
  readonly cleaningPerYearPkr: number;
  readonly inverterReplacementYear: number;
  readonly inverterCostPkr: number;
  readonly degradationPerYear: number;
  /**
   * Stop counting after this many years. Defaults to the 25-year panel horizon.
   *
   * A battery needs it: lithium is specified for 15 to 20 years and a fixed
   * number of cycles, and letting its cashflow run for 25 would let it pay back
   * on money it earns after it is dead.
   */
  readonly horizonYears?: number;
}

/**
 * Years to break even, by walking a cumulative cashflow.
 *
 * `solar-costs.json` notes that any payback ignoring cleaning, inverter
 * replacement and degradation is optimistic by roughly a year, so all three are
 * modelled. Returns a fractional year, or null if it never breaks even inside
 * the horizon.
 *
 * No discounting. A real NPV would need a discount rate, and picking one for a
 * Pakistani household with no stated alternative use of capital would be a
 * bigger fabrication than the thing it fixes. Simple payback is also the number
 * installers quote, so it is the number a user can compare.
 */
export function paybackYears(s: CashflowScenario): number | null {
  const horizon = s.horizonYears ?? ANALYSIS_HORIZON_YEARS;
  let cumulative = -s.upfrontPkr;
  for (let year = 1; year <= horizon; year++) {
    const degraded = s.year1BenefitPkr * Math.pow(1 - s.degradationPerYear, year - 1);
    let net = degraded - s.cleaningPerYearPkr;
    if (year === s.inverterReplacementYear) net -= s.inverterCostPkr;
    const before = cumulative;
    cumulative += net;
    if (before < 0 && cumulative >= 0) {
      return Math.round((year - 1 + (net === 0 ? 0 : -before / net)) * 10) / 10;
    }
  }
  return null;
}
