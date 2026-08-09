import { SolarInputError, type CostAnchor, type SolarCosts } from './types';

/**
 * Installed cost for an arbitrary kWp, interpolated between the anchor points
 * in `solar-costs.json`.
 *
 * Two defects in the source data this has to handle.
 *
 * DEFECT 1, the step at 3 kW. The table has no entry below 3 kW; the file
 * carries a separate `_smallSystemWarning` of Rs 150-200/W for 1-2 kW systems.
 * Applied as a hard step, a 2 kW system prices at Rs 200/W against a 3 kW
 * system at Rs 164/W, so 2 kW looks worse than 3 kW and the size sweep skips
 * it. Below the smallest anchor this module interpolates from the small-system
 * rate up to the anchor rate rather than stepping.
 *
 * DEFECT 2, the 10 kW anchor is non-monotonic. Per-watt cost falls 117 -> 99 ->
 * 86 from 3 to 8 kW, then RISES to 90 at 10 kW, then falls to 81 at 15 kW. A
 * cost curve that bends upward and back down puts a spurious local optimum at
 * 8 kW. Almost certainly an artefact of different vendor sources for different
 * sizes rather than a real market feature.
 *
 * `assertMonotonicPerWatt` detects this rather than silently smoothing it,
 * because inventing a monotonic curve would be inventing data. The advisor
 * surfaces it as an assumption. Three real Lahore quotes replace the whole
 * table and make the question go away.
 */

export interface InterpolatedCost {
  readonly kwp: number;
  readonly installedPkr: readonly [low: number, high: number];
  readonly perWattPkr: readonly [low: number, high: number];
  readonly extrapolatedBelowAnchors: boolean;
}

/** Anchors whose per-watt cost does not fall as capacity rises. */
export function findNonMonotonicAnchors(anchors: readonly CostAnchor[]): CostAnchor[] {
  const sorted = [...anchors].sort((a, b) => a.kwp - b.kwp);
  const bad: CostAnchor[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1].installedPkr[0] / (sorted[i - 1].kwp * 1000);
    const cur = sorted[i].installedPkr[0] / (sorted[i].kwp * 1000);
    if (cur > prev) bad.push(sorted[i]);
  }
  return bad;
}

function lerp(x: number, x0: number, x1: number, y0: number, y1: number): number {
  if (x1 === x0) return y0;
  return y0 + ((x - x0) * (y1 - y0)) / (x1 - x0);
}

/**
 * Interpolate in PER-WATT space, not total-cost space.
 *
 * Interpolating total cost linearly between anchors implies a straight line
 * through points that are themselves the product of a falling per-watt rate and
 * a rising capacity, which reintroduces curvature artefacts between anchors.
 * Per-watt is the quantity that actually varies smoothly with size.
 */
export function installedCost(kwp: number, costs: SolarCosts): InterpolatedCost {
  if (!Number.isFinite(kwp) || kwp <= 0) {
    throw new SolarInputError('kwp', `must be a positive finite number, received ${kwp}`);
  }
  if (kwp < costs.minQuotableKwp) {
    throw new SolarInputError(
      'kwp',
      `${kwp} kWp is below the minimum quotable size of ${costs.minQuotableKwp} kWp. ` +
        'There is no reliable published pricing below this and fixed costs dominate.',
    );
  }
  if (kwp > costs.maxQuotableKwp) {
    throw new SolarInputError(
      'kwp',
      `${kwp} kWp is above the maximum quotable size of ${costs.maxQuotableKwp} kWp.`,
    );
  }

  const sorted = [...costs.anchors].sort((a, b) => a.kwp - b.kwp);
  if (sorted.length < 2) throw new SolarInputError('costs.anchors', 'need at least two anchors');

  const perWatt = (a: CostAnchor): [number, number] => [
    a.installedPkr[0] / (a.kwp * 1000),
    a.installedPkr[1] / (a.kwp * 1000),
  ];

  let lo: number;
  let hi: number;
  let extrapolated = false;

  const first = sorted[0];
  const last = sorted[sorted.length - 1];

  if (kwp <= first.kwp) {
    // Ramp from the small-system rate to the first anchor rather than stepping.
    extrapolated = true;
    const [aLo, aHi] = perWatt(first);
    const from = costs.smallSystemBelowKwp;
    lo = lerp(kwp, from, first.kwp, costs.smallSystemPerWattPkr[0], aLo);
    hi = lerp(kwp, from, first.kwp, costs.smallSystemPerWattPkr[1], aHi);
    // Never quote a small system as cheaper per watt than the first anchor.
    lo = Math.max(lo, aLo);
    hi = Math.max(hi, aHi);
  } else if (kwp >= last.kwp) {
    [lo, hi] = perWatt(last);
  } else {
    let i = 0;
    while (i < sorted.length - 2 && sorted[i + 1].kwp < kwp) i++;
    const a = sorted[i];
    const b = sorted[i + 1];
    const [aLo, aHi] = perWatt(a);
    const [bLo, bHi] = perWatt(b);
    lo = lerp(kwp, a.kwp, b.kwp, aLo, bLo);
    hi = lerp(kwp, a.kwp, b.kwp, aHi, bHi);
  }

  const watts = kwp * 1000;
  return {
    kwp,
    installedPkr: [Math.round(lo * watts), Math.round(hi * watts)],
    perWattPkr: [Math.round(lo * 10) / 10, Math.round(hi * 10) / 10],
    extrapolatedBelowAnchors: extrapolated,
  };
}

/**
 * One-time regulatory cost. Zero for domestic rooftop under the current
 * exemption threshold.
 */
export function regulatoryCost(kwp: number, costs: SolarCosts): number {
  return kwp <= costs.licenceFeeExemptBelowKwp ? 0 : Math.round(kwp * costs.licenceFeePerKwPkr);
}
