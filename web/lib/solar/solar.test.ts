import { describe, expect, it } from 'vitest';
import costsJson from '@/data/solar-costs.json';
import resourceJson from '@/data/solar-resource.json';
import shapesJson from '@/data/household-load-shape.json';
import appliancesJson from '@/data/appliance-wattages.json';
import tariffJson from '@/data/2026-CY.json';

import {
  buildBreakdown,
  rankedActions,
  seasonFactor,
  type ApplianceSpec,
  type Upgrade,
} from '../bill/appliances';
import { loadTariff } from '../bill/loadTariff';
import { findNonMonotonicAnchors, installedCost, regulatoryCost } from './costCurve';
import { assessEligibility, isBlocked, NET_BILLING_START } from './eligibility';
import { toCityResource, toLoadShapes, toSolarCosts } from './loadSolarData';
import { assessBattery } from './battery';
import { blendProfile, computeMonthlyFlow, computeYear } from './selfConsumption';
import { adviseSolar, adviseSolarBothPaths, paybackYears, sweepWithStorage } from './solarAdvisor';
import type { AdvisorInputs, Household, LoadShapes, PathComparison } from './types';
import { SolarInputError } from './types';

const tariff = loadTariff(tariffJson, {
  protectedSlabModel: 'telescopic',
  unprotectedSlabModel: 'telescopic',
  lifelineSlabModel: 'repricing',
  fixedChargeBasis: 'perConsumer',
});
const costs = toSolarCosts(costsJson);
const shapes = toLoadShapes(shapesJson);
const lahore = toCityResource(resourceJson, 'Lahore');
const karachi = toCityResource(resourceJson, 'Karachi');

const inputs: AdvisorInputs = { tariff, resource: lahore, shapes, costs, slabModelPolicy: 'conservative' };

const household = (over: Partial<Household> = {}): Household => ({
  city: 'Lahore',
  monthlyUnits: 400,
  status: 'unprotected',
  sanctionedLoadKw: 5,
  occupancy: 'someone_home',
  connectionPhase: 'three',
  ...over,
});

/**
 * A household that uses almost everything between 09:00 and 16:00 and next to
 * nothing after dark. Constructed rather than taken from the data file, because
 * the point is to isolate the evening-load limit on battery cycling and no real
 * profile in the file does that.
 */
function daytimeHeavyShapes(): LoadShapes {
  const share = Array.from({ length: 24 }, (_, h) => (h >= 9 && h < 16 ? 0.14 : 0.002));
  const total = share.reduce((a, b) => a + b, 0);
  const normalised = share.map((v) => v / total);
  return {
    ...shapes,
    profiles: {
      summer_someone_home: { hourlyShare: normalised },
      summer_empty_daytime: { hourlyShare: normalised },
      winter_someone_home: { hourlyShare: normalised },
      winter_empty_daytime: { hourlyShare: normalised },
    },
  };
}

describe('self-consumption is a function of system size', () => {
  const ratioAt = (kwp: number, units = 400) =>
    computeMonthlyFlow({
      monthIndex: 5,
      monthlyUnits: units,
      kwp,
      resource: lahore,
      shapes,
      occupancy: 'someone_home',
      summerWeight: 1,
    }).selfConsumptionRatio;

  it('falls monotonically as the system grows', () => {
    const ratios = [1, 2, 3, 5, 8, 10].map((k) => ratioAt(k));
    for (let i = 1; i < ratios.length; i++) {
      expect(ratios[i]).toBeLessThan(ratios[i - 1]);
    }
    expect(ratios[0]).toBeGreaterThan(0.9);
    expect(ratios[ratios.length - 1]).toBeLessThan(0.35);
  });

  it('rises as household consumption grows, at fixed size', () => {
    const ratios = [150, 250, 400, 600, 900].map((u) => ratioAt(3, u));
    for (let i = 1; i < ratios.length; i++) {
      expect(ratios[i]).toBeGreaterThan(ratios[i - 1]);
    }
  });

  it('is NOT the stored generationOverlapProxy except near one specific size', () => {
    // The stored constant is the ratio at the size where generation equals
    // consumption. This asserts we understand what that number was, and that
    // using it anywhere else would be wrong.
    const stored = (shapesJson as any).profiles.summer_someone_home.generationOverlapProxy;
    const junePerKwp = lahore.monthlyRooftopKwhPerKwp[5];
    const balancedKwp = 400 / junePerKwp;
    expect(ratioAt(balancedKwp)).toBeCloseTo(stored, 1);
    // Twice that size and the constant is badly wrong.
    expect(Math.abs(ratioAt(balancedKwp * 2) - stored)).toBeGreaterThan(0.15);
  });

  it('self-sufficiency rises while self-consumption falls', () => {
    const small = computeMonthlyFlow({
      monthIndex: 5, monthlyUnits: 400, kwp: 2, resource: lahore, shapes,
      occupancy: 'someone_home', summerWeight: 1,
    });
    const big = computeMonthlyFlow({
      monthIndex: 5, monthlyUnits: 400, kwp: 8, resource: lahore, shapes,
      occupancy: 'someone_home', summerWeight: 1,
    });
    expect(big.selfConsumptionRatio).toBeLessThan(small.selfConsumptionRatio);
    expect(big.selfSufficiencyRatio).toBeGreaterThan(small.selfSufficiencyRatio);
  });

  it('an empty house absorbs less than an occupied one', () => {
    const base = { monthIndex: 5, monthlyUnits: 400, kwp: 3, resource: lahore, shapes, summerWeight: 1 } as const;
    const home = computeMonthlyFlow({ ...base, occupancy: 'someone_home' });
    const empty = computeMonthlyFlow({ ...base, occupancy: 'empty_daytime' });
    expect(empty.selfConsumptionRatio).toBeLessThan(home.selfConsumptionRatio);
  });
});

describe('net billing semantics', () => {
  it('export does not reduce billed units', () => {
    const f = computeMonthlyFlow({
      monthIndex: 5, monthlyUnits: 400, kwp: 10, resource: lahore, shapes,
      occupancy: 'empty_daytime', summerWeight: 1,
    });
    expect(f.exportedKwh).toBeGreaterThan(300); // heavily oversized, lots exported
    // Under net metering this would have driven net import toward zero.
    expect(f.netImportUnits).toBeCloseTo(400 - f.selfConsumedKwh, 5);
    expect(f.netImportUnits).toBeGreaterThan(100);
  });

  it('never reports negative net import', () => {
    const f = computeMonthlyFlow({
      monthIndex: 5, monthlyUnits: 50, kwp: 15, resource: lahore, shapes,
      occupancy: 'someone_home', summerWeight: 1,
    });
    expect(f.netImportUnits).toBeGreaterThanOrEqual(0);
  });
});

describe('savings are differenced, not multiplied by a rate', () => {
  it('captures recovery of protected status across the 200-unit threshold', () => {
    // A protected household at 250 units is billed unprotected. Solar that
    // takes them under 200 restores protected pricing for the whole month,
    // which a marginal-rate multiplication cannot see.
    const h = household({ monthlyUnits: 250, status: 'protected', sanctionedLoadKw: 5 });
    const advice = adviseSolar(h, inputs);
    const withSolar = advice.sizes.find((s) => s.kwp === 3)!;
    const perUnit = withSolar.annualBillSavingPkr / withSolar.annualSelfConsumedKwh;
    // Far above any single band rate in the table.
    expect(perUnit).toBeGreaterThan(40);
  });

  it('the conservative policy reports the smaller of the two interpretations', () => {
    const h = household({ monthlyUnits: 450 });
    const conservative = adviseSolar(h, { ...inputs, slabModelPolicy: 'conservative' });
    const repricing = adviseSolar(h, { ...inputs, slabModelPolicy: 'repricing' });
    const telescopic = adviseSolar(h, { ...inputs, slabModelPolicy: 'telescopic' });
    const at3 = (a: typeof conservative) => a.sizes.find((s) => s.kwp === 3)!.annualBillSavingPkr;
    expect(at3(conservative)).toBeLessThanOrEqual(Math.min(at3(repricing), at3(telescopic)));
  });
});

describe('cost curve', () => {
  it('refuses sizes below the smallest real price anchor', () => {
    // The floor is 3 kWp because that is the smallest size solar-costs.json
    // actually prices. Below it the file only carries a warning sentence, and
    // quoting an invented price recommended 1 kWp to a 271-unit household.
    expect(costs.minQuotableKwp).toBe(3);
    expect(() => installedCost(2, costs)).toThrow(SolarInputError);
    expect(() => installedCost(2.99, costs)).toThrow(SolarInputError);
    expect(() => installedCost(3, costs)).not.toThrow();
  });

  it('falls in per-watt cost as size rises, across the supported range', () => {
    const at = (k: number) => installedCost(k, costs).perWattPkr[0];
    expect(at(5)).toBeLessThan(at(3));
    expect(at(8)).toBeLessThan(at(5));
  });

  it('detects the non-monotonic 10 kW anchor rather than smoothing it away', () => {
    const bad = findNonMonotonicAnchors(costs.anchors);
    expect(bad.map((a) => a.kwp)).toContain(10);
  });

  it('refuses to quote outside the supported range', () => {
    expect(() => installedCost(0.5, costs)).toThrow(SolarInputError);
    expect(() => installedCost(20, costs)).toThrow(SolarInputError);
  });

  it('charges no licence fee for domestic rooftop under 25 kW', () => {
    expect(regulatoryCost(5, costs)).toBe(0);
    expect(regulatoryCost(15, costs)).toBe(0);
  });
});

describe('eligibility', () => {
  it('flags single phase as a cost, not a dead end', () => {
    const f = assessEligibility(household({ connectionPhase: 'single' }), 3, costs);
    const phase = f.find((x) => x.code === 'SINGLE_PHASE_CONNECTION')!;
    expect(phase.severity).toBe('warning');
    expect(isBlocked(f)).toBe(false);
    expect(phase.impliedCostPkr![0]).toBeGreaterThan(0);
  });

  it('blocks expansion for a grandfathered net-metering household', () => {
    const f = assessEligibility(household({ existingAgreementDate: '2025-06-01' }), 3, costs);
    expect(f.some((x) => x.code === 'GRANDFATHERED_DO_NOT_MODIFY' && x.severity === 'blocking')).toBe(true);
  });

  it('does not grandfather an agreement signed after the cutover', () => {
    const f = assessEligibility(household({ existingAgreementDate: '2026-03-01' }), 3, costs);
    expect(f.some((x) => x.code === 'GRANDFATHERED_DO_NOT_MODIFY')).toBe(false);
    expect(NET_BILLING_START).toBe('2026-02-09');
  });

  it('blocks capacity above sanctioned load', () => {
    const f = assessEligibility(household({ sanctionedLoadKw: 3 }), 5, costs);
    expect(f.some((x) => x.code === 'EXCEEDS_SANCTIONED_LOAD' && x.severity === 'blocking')).toBe(true);
  });

  it('always tells the user to check transformer saturation', () => {
    const f = assessEligibility(household(), 3, costs);
    expect(f.some((x) => x.code === 'TRANSFORMER_SATURATION_UNKNOWN')).toBe(true);
  });
});

describe('payback', () => {
  it('is longer once inverter replacement and degradation are included', () => {
    const naive = 500_000 / 120_000;
    const modelled = paybackYears({
      upfrontPkr: 500_000,
      year1BenefitPkr: 120_000,
      cleaningPerYearPkr: 5_500,
      inverterReplacementYear: 8,
      inverterCostPkr: 150_000,
      degradationPerYear: 0.005,
    })!;
    expect(modelled).toBeGreaterThan(naive);
  });

  it('returns null when a system never breaks even', () => {
    expect(
      paybackYears({
        upfrontPkr: 900_000,
        year1BenefitPkr: 8_000,
        cleaningPerYearPkr: 5_500,
        inverterReplacementYear: 8,
        inverterCostPkr: 150_000,
        degradationPerYear: 0.005,
      }),
    ).toBeNull();
  });

  it('lands in the 3 to 6 year band for a typical Lahore household', () => {
    // solar-costs.json: anything much better than 3 years is a bug.
    const advice = adviseSolar(household({ monthlyUnits: 500 }), inputs);
    const rec = advice.recommended!;
    expect(rec.paybackYears[0]!).toBeGreaterThan(2.5);
    expect(rec.paybackYears[1]!).toBeLessThan(8);
  });
});

describe('recommendation', () => {
  it('does not collapse to the smallest quotable system', () => {
    // Regression guard. Minimising total payback recommended 1 kWp to a
    // 600-unit household, because a system that small has a self-consumption
    // ratio of 1.00. Nobody installs that and it barely moves the bill.
    const advice = adviseSolar(household({ monthlyUnits: 600, sanctionedLoadKw: 10 }), inputs);
    expect(advice.recommended!.kwp).toBeGreaterThanOrEqual(costs.minQuotableKwp);
    expect(advice.recommended!.kwp).toBeGreaterThanOrEqual(3);
  });

  it('climbs while each increment pays for itself and stops when it does not', () => {
    const budget = 7;
    const advice = adviseSolar(household({ monthlyUnits: 600, sanctionedLoadKw: 10 }), {
      ...inputs,
      paybackBudgetYears: budget,
    });
    const ordered = [...advice.sizes]
      .filter((s) => s.paybackYears[1] !== null)
      .sort((a, b) => a.kwp - b.kwp);
    const recIndex = ordered.findIndex((s) => s.kwp === advice.recommended!.kwp);

    const marginal = (i: number) => {
      const dCost = ordered[i].upfrontCostPkr[1] - ordered[i - 1].upfrontCostPkr[1];
      const dBenefit = ordered[i].annualNetBenefitPkr - ordered[i - 1].annualNetBenefitPkr;
      return dBenefit > 0 ? dCost / dBenefit : Infinity;
    };

    for (let i = 1; i <= recIndex; i++) {
      expect(marginal(i)).toBeLessThanOrEqual(budget);
    }
    if (recIndex + 1 < ordered.length) {
      expect(marginal(recIndex + 1)).toBeGreaterThan(budget);
    }
  });

  it('recommends a smaller system to a house that is empty during the day', () => {
    // Same consumption, same city, less daytime absorption, so the marginal
    // kilowatt stops paying sooner.
    const base = { monthlyUnits: 600, sanctionedLoadKw: 10 } as const;
    const home = adviseSolar(household({ ...base, occupancy: 'someone_home' }), inputs);
    const empty = adviseSolar(household({ ...base, occupancy: 'empty_daytime' }), inputs);
    expect(empty.recommended!.kwp).toBeLessThanOrEqual(home.recommended!.kwp);
  });

  it('a tighter payback budget never recommends a larger system', () => {
    const h = household({ monthlyUnits: 600, sanctionedLoadKw: 10 });
    const budgets = [10, 8, 7, 6];
    const sizes = budgets.map(
      (b) => adviseSolar(h, { ...inputs, paybackBudgetYears: b }).recommended?.kwp ?? 0,
    );
    for (let i = 1; i < sizes.length; i++) {
      expect(sizes[i]).toBeLessThanOrEqual(sizes[i - 1]);
    }
  });

  it('recommends nothing when no size clears a very tight budget', () => {
    const advice = adviseSolar(household({ monthlyUnits: 600, sanctionedLoadKw: 10 }), {
      ...inputs,
      paybackBudgetYears: 2,
    });
    expect(advice.recommended).toBeNull();
    expect(advice.recommendationReason).toMatch(/No size pays back/);
  });

  it('never recommends more than sanctioned load', () => {
    const advice = adviseSolar(household({ sanctionedLoadKw: 3 }), inputs);
    expect(advice.recommended!.kwp).toBeLessThanOrEqual(3);
  });

  it('refuses to recommend anything to a grandfathered household', () => {
    const advice = adviseSolar(household({ existingAgreementDate: '2025-06-01' }), inputs);
    expect(advice.canRecommend).toBe(false);
    expect(advice.recommended).toBeNull();
    expect(advice.recommendationReason).toContain('blocking');
  });

  it('says so plainly when solar does not pay at low consumption', () => {
    const advice = adviseSolar(household({ monthlyUnits: 90, status: 'protected' }), inputs);
    if (advice.recommended === null) {
      expect(advice.recommendationReason).toMatch(/No size pays back|pays back/);
    } else {
      expect(advice.recommended.paybackYears[1]!).toBeGreaterThan(6);
    }
  });

  it('carries the load-shape caveat in every set of assumptions', () => {
    const advice = adviseSolar(household(), inputs);
    const text = advice.assumptions.join(' ');
    expect(text).toContain('SYNTHETIC');
    // The export rate is the single biggest revision risk to any payback here,
    // so the user must be told it can move.
    expect(text).toMatch(/NEPRA can revise/);
    expect(text).toMatch(/three itemised quotes/);
  });
});

describe('sanctioned load is not a universal cap', () => {
  // Sanctioned load is high enough that grid-tied is limited by economics
  // rather than by the ceiling, so the two paths are actually comparable.
  const unconstrained = { monthlyUnits: 700, sanctionedLoadKw: 15 } as const;

  it('values surplus at zero on the independent path', () => {
    const both = adviseSolarBothPaths(household(unconstrained), inputs);
    const at8 = (a: typeof both.gridTied) => a.sizes.find((s) => s.kwp === 8)!;
    expect(at8(both.independent).annualExportedKwh).toBeGreaterThan(0);
    expect(at8(both.independent).annualExportCreditPkr).toBe(0);
    expect(at8(both.gridTied).annualExportCreditPkr).toBeGreaterThan(0);
  });

  it('therefore recommends a system no larger than grid-tied for the same house', () => {
    const both = adviseSolarBothPaths(household(unconstrained), inputs);
    expect(both.independent.recommended!.kwp).toBeLessThanOrEqual(both.gridTied.recommended!.kwp);
  });

  it('raises no Prosumer Regulations finding on the independent path', () => {
    // Neither the phase gate, nor the load ceiling, nor transformer saturation.
    // All three are conditions of applying to the DISCO, and there is no
    // application on this path.
    const h = household({ connectionPhase: 'single', sanctionedLoadKw: 2 });
    const independent = adviseSolar(h, { ...inputs, path: 'independent' });
    const codes = independent.eligibility.map((f) => f.code);
    expect(codes).not.toContain('SINGLE_PHASE_CONNECTION');
    expect(codes).not.toContain('EXCEEDS_SANCTIONED_LOAD');
    expect(codes).not.toContain('TRANSFORMER_SATURATION_UNKNOWN');
    // But it must say the house goes dark at sunset without storage.
    expect(codes).toContain('INDEPENDENT_NEEDS_BATTERY');
  });

  it('gives a single-phase household a real recommendation', () => {
    // The finding this replaces read as "you cannot install solar", which was
    // false. A single-phase household can install today; it just cannot sell
    // anything back.
    const h = household({ connectionPhase: 'single', monthlyUnits: 500, sanctionedLoadKw: 3 });
    const independent = adviseSolar(h, { ...inputs, path: 'independent' });
    expect(independent.canRecommend).toBe(true);
    expect(independent.recommended!.kwp).toBeGreaterThanOrEqual(costs.minQuotableKwp);
    // Not capped by the 3 kW sanctioned load, which does not apply here.
    expect(independent.sizes.some((s) => s.kwp > 3)).toBe(true);
  });

  it('still caps grid-tied at sanctioned load', () => {
    const gridTied = adviseSolar(household({ monthlyUnits: 700, sanctionedLoadKw: 5 }), inputs);
    expect(Math.max(...gridTied.sizes.map((s) => s.kwp))).toBeLessThanOrEqual(5);
  });
});

describe('a household that already has panels', () => {
  const existing = (over: Partial<NonNullable<Household['existingSystem']>> = {}) =>
    household({
      monthlyUnits: 600,
      sanctionedLoadKw: 10,
      existingSystem: { kwp: 5, path: 'grid_tied', ...over },
    });

  it('quantifies what a 2020 agreement forfeits, in rupees', () => {
    // This is the single most valuable thing the tool can say, and before this
    // change the form never asked, so the warning was unreachable.
    const both = adviseSolarBothPaths(existing({ agreementDate: '2020-05-01', monthlyExportKwh: 200 }), inputs);
    expect(both.comparison.verdict).toBe('expand_forfeits_grandfathering');

    const g = both.comparison.grandfathering!;
    expect(g.provenance).toBe('measured'); // they read it off their bill
    expect(g.oldRatePkrPerUnit).toBe(25.9);
    expect(g.newRatePkrPerUnit).toBe(costs.exportCreditPkrPerUnit);
    expect(g.annualLossPkr).toBeCloseTo(200 * 12 * (25.9 - costs.exportCreditPkrPerUnit), 6);
    expect(both.comparison.headline).toMatch(/old (rate|buyback rate)/i);
    // And it stays a blocking finding, not merely a note.
    expect(both.gridTied.canRecommend).toBe(false);
  });

  it('does not claim the old rate wins when the arithmetic says it loses', () => {
    // The forfeit stays blocking either way, because the regulation is unchanged
    // and the rate is gone for good. But the headline must not assert something
    // the figures directly under it contradict.
    const both = adviseSolarBothPaths(existing({ agreementDate: '2020-05-01', monthlyExportKwh: 200 }), inputs);
    const g = both.comparison.grandfathering!;
    expect(g.lossExceedsGain).toBe(false); // expanding earns more, on paper
    expect(both.comparison.verdict).toBe('expand_forfeits_grandfathering');
    expect(both.comparison.headline).not.toMatch(/worth more than more panels/);
    expect(both.comparison.body.join(' ')).toMatch(/genuinely close/);
    // And it must say why the two sides of that comparison are not equally solid.
    expect(both.comparison.body.join(' ')).toMatch(/is certain[\s\S]*is our estimate/);
  });

  it('says plainly not to when the old rate really does win', () => {
    // A big exporter forfeits far more than a small increment could earn back.
    const both = adviseSolarBothPaths(existing({ agreementDate: '2020-05-01', monthlyExportKwh: 2000 }), inputs);
    expect(both.comparison.grandfathering!.lossExceedsGain).toBe(true);
    expect(both.comparison.headline).toMatch(/Leave your system alone/);
    expect(both.comparison.body.join(' ')).toMatch(/end up worse off/);
  });

  it('estimates the export figure when they do not know it, and labels it as such', () => {
    const both = adviseSolarBothPaths(existing({ agreementDate: '2020-05-01' }), inputs);
    const g = both.comparison.grandfathering!;
    expect(g.provenance).toBe('estimated');
    expect(g.monthlyExportKwh).toBeGreaterThan(0);
    expect(both.comparison.body.join(' ')).toMatch(/worked it out from the size of your system/);
  });

  it('does not grandfather an independent existing system, which never had an export rate', () => {
    const both = adviseSolarBothPaths(
      existing({ path: 'independent', agreementDate: '2020-05-01' }),
      inputs,
    );
    expect(both.comparison.grandfathering).toBeNull();
    expect(both.comparison.verdict).not.toBe('expand_forfeits_grandfathering');
  });

  it('prices the increment only, ignoring what the existing array cost', () => {
    const both = adviseSolarBothPaths(existing({ agreementDate: '2026-06-01' }), inputs);
    const e = both.comparison.expansion!;
    expect(e.fromKwp).toBe(5);
    // Strictly less than a whole system of the recommended size would cost.
    const whole = both.gridTied.sizes.find((s) => s.kwp === e.toKwp);
    if (whole) expect(e.incrementalCostPkr[1]).toBeLessThan(whole.installedCostPkr[1]);
    expect(['expand', 'do_not_expand']).toContain(both.comparison.verdict);
  });

  it('tells a household to stop when no increment pays for itself', () => {
    const both = adviseSolarBothPaths(existing({ agreementDate: '2026-06-01' }), {
      ...inputs,
      paybackBudgetYears: 3,
    });
    expect(both.comparison.expansion!.clearsBudget).toBe(false);
    expect(both.comparison.expansion!.ceilingReached).toBe(false);
    expect(both.comparison.verdict).toBe('do_not_expand');
    expect(both.comparison.body.join(' ')).toMatch(/already covers most of what you use during the day/);
  });

  it('says something different when the array is already at the sanctioned-load ceiling', () => {
    // Not the same situation and it must not read the same. There is a known
    // fix for this one: apply for a load extension.
    const both = adviseSolarBothPaths(
      household({
        monthlyUnits: 600,
        sanctionedLoadKw: 5,
        existingSystem: { kwp: 5, path: 'grid_tied', agreementDate: '2026-06-01' },
      }),
      inputs,
    );
    expect(both.comparison.expansion!.ceilingReached).toBe(true);
    expect(both.comparison.verdict).toBe('do_not_expand');
    expect(both.comparison.body.join(' ')).toMatch(/load extension/);
  });
});

describe('seasonality actually reaches the answer', () => {
  it('Karachi July generation is well below its March generation', () => {
    const year = computeYear({
      monthlyUnits: 400, kwp: 3, resource: karachi, shapes,
      occupancy: 'someone_home',
      summerWeight: [0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0],
    });
    expect(year[2].generationKwh / year[6].generationKwh).toBeGreaterThan(1.5);
  });

  it('blends shoulder months instead of forcing them into one season', () => {
    const summer = blendProfile(shapes, 'someone_home', 1);
    const winter = blendProfile(shapes, 'someone_home', 0);
    const mid = blendProfile(shapes, 'someone_home', 0.5);
    for (let h = 0; h < 24; h++) {
      expect(mid[h]).toBeCloseTo((summer[h] + winter[h]) / 2, 6);
    }
  });

  it('rejects a summer weight outside [0, 1]', () => {
    expect(() => blendProfile(shapes, 'someone_home', 1.5)).toThrow(SolarInputError);
  });
});

describe('the verdict is a recommendation with a reason, not a table', () => {
  const verdictOf = (over: Partial<Household> = {}, over2: Partial<AdvisorInputs> = {}) =>
    adviseSolarBothPaths(household({ monthlyUnits: 600, sanctionedLoadKw: 10, ...over }), {
      ...inputs,
      ...over2,
    }).comparison;

  it('tells a single-phase household it can install today, without the DISCO', () => {
    // Before this change the phase finding read as "you cannot install solar".
    // It should read "you cannot SELL BACK without upgrading".
    const c = verdictOf({ connectionPhase: 'single' });
    expect(c.verdict).toBe('install_independent_only');
    expect(c.recommendedPath).toBe('independent');
    expect(c.body.join(' ')).toMatch(/without applying to your electricity company/);
    // And it must say what they give up.
    expect(c.body.join(' ')).toMatch(/wasted|thrown away/);
    expect(c.body.join(' ')).toMatch(/nothing after dark/);
  });

  it('recommends grid-tied outright when the connection allows it', () => {
    const c = verdictOf({ connectionPhase: 'three' });
    expect(c.verdict).toBe('install');
    expect(c.recommendedPath).toBe('grid_tied');
    // Size, payback and cost all present, and payback is a range.
    expect(c.headline).toMatch(/\d+(\.\d+)? kW/);
    expect(c.body.join(' ')).toMatch(/pays for itself in .* to .* years/);
    expect(c.body.join(' ')).toMatch(/Rs [\d,]+ to Rs [\d,]+/);
    // And it warns that installers oversize.
    expect(c.body.join(' ')).toMatch(/bigger than this/);
  });

  it('tells an unsure household to go and read the phase off its bill', () => {
    expect(verdictOf({ connectionPhase: 'unknown' }).body.join(' ')).toMatch(
      /printed on your bill and on the meter/,
    );
  });

  it('says WHY when solar is not worth it, in the first sentence', () => {
    const c = verdictOf({ monthlyUnits: 120, status: 'protected', sanctionedLoadKw: 2 });
    expect(c.verdict).toBe('not_worth_it');
    expect(c.headline).toMatch(/do not use enough units/);
    expect(c.recommendedPath).toBeNull();
  });

  it('carries an Urdu headline alongside every English one', () => {
    const cases: PathComparison[] = [
      verdictOf({ connectionPhase: 'three' }),
      verdictOf({ connectionPhase: 'single' }),
      verdictOf({ monthlyUnits: 120, status: 'protected', sanctionedLoadKw: 2 }),
      verdictOf({ existingSystem: { kwp: 5, path: 'grid_tied', agreementDate: '2020-01-01' } }),
      verdictOf({ existingSystem: { kwp: 5, path: 'grid_tied', agreementDate: '2026-06-01' } }),
    ];
    const seen = new Set(cases.map((c) => c.verdict));
    expect(seen.size).toBeGreaterThanOrEqual(4);
    for (const c of cases) {
      expect(c.headlineUr.length).toBeGreaterThan(0);
      // Urdu block, so the page is never left with an English-only heading.
      expect(c.headlineUr).toMatch(/[؀-ۿ]/);
      /* And the body with it. The headline alone in Urdu over an English
         paragraph is the worst of the three states: it looks translated. */
      expect(c.bodyUr.length, 'bodyUr is not the same length as body').toBe(c.body.length);
      for (const line of c.bodyUr) expect(line).toMatch(/[؀-ۿ]/);
      expect(c.body.length).toBeGreaterThan(0);
    }
  });

  it('avoids the jargon a first-time reader would have to decode', () => {
    for (const c of [verdictOf({ connectionPhase: 'three' }), verdictOf({ connectionPhase: 'single' })]) {
      const text = `${c.headline} ${c.body.join(' ')}`.toLowerCase();
      for (const word of ['self-consumption', 'exported', 'kwp', 'net billing', 'prosumer', 'ratio']) {
        expect(text).not.toContain(word);
      }
    }
  });
});

describe('batteries', () => {
  const big = household({ monthlyUnits: 700, sanctionedLoadKw: 15 });
  const battery = (path: 'grid_tied' | 'independent', capacityKwh = 10, h = big) =>
    assessBattery({ household: h, inputs: { ...inputs, path }, kwp: 8, capacityKwh, path })!;

  it('is worth strictly more on the independent path than on grid-tied', () => {
    // Grid-tied, the surplus was already earning the export credit, so only the
    // spread is new. Independent, the alternative to storing is throwing it
    // away, so the whole retail rate is new.
    const g = battery('grid_tied');
    const i = battery('independent');
    expect(i.valuePerKwhCycledPkr).toBeGreaterThan(g.valuePerKwhCycledPkr);
    expect(i.annualValuePkr).toBeGreaterThan(g.annualValuePkr);
  });

  it('forfeits the FULL export credit but recovers only the efficiency of a unit', () => {
    // The asymmetry is the whole point of the grid-tied formula. A unit put into
    // the battery gives up its export credit in full, and only `rte` of a unit
    // comes back out to displace a retail one. Charging the efficiency against
    // the credit as well would refund part of a loss that is total.
    const rte = costs.battery.roundTripEfficiency;
    const b = battery('grid_tied');
    const m = b.monthly.find((x) => x.cycledKwh > 0)!;
    const correct = m.marginalRatePkrPerUnit * rte - costs.exportCreditPkrPerUnit;
    const flattering = (m.marginalRatePkrPerUnit - costs.exportCreditPkrPerUnit) * rte;
    expect(m.valuePkr / m.cycledKwh).toBeCloseTo(correct, 6);
    expect(correct).toBeLessThan(flattering);
  });

  it('never makes the recommended array smaller', () => {
    // The joint sweep exists because a battery makes a LARGER array worth
    // buying: surplus stops being wasted. If adding storage ever shrank the
    // recommendation, the two axes were being optimised separately.
    for (const path of ['grid_tied', 'independent'] as const) {
      const sweep = sweepWithStorage(big, { ...inputs, path });
      const free = sweep.batteryFree!;
      for (const o of sweep.options) {
        expect(o.kwp).toBeGreaterThanOrEqual(free.kwp);
      }
      expect(sweep.best!.kwp).toBeGreaterThanOrEqual(free.kwp);
    }
  });

  it('is capped by evening load, so a house that is dark and quiet at night gets little', () => {
    // Same surplus, same capacity. The only difference is that this household
    // uses almost nothing after sunset, so there is nothing to discharge into.
    const daytimeOnly = daytimeHeavyShapes();
    const normal = battery('grid_tied', 10);
    const quiet = assessBattery({
      household: big,
      inputs: { ...inputs, shapes: daytimeOnly, path: 'grid_tied' },
      kwp: 8,
      capacityKwh: 10,
      path: 'grid_tied',
    })!;
    expect(quiet.annualCycledKwh).toBeLessThan(normal.annualCycledKwh * 0.5);
    expect(quiet.bindingLimit).toBe('evening_load');
    expect(quiet.annualValuePkr).toBeLessThan(normal.annualValuePkr);
  });

  it('never gives peak shifting as a reason to buy one', () => {
    // Without a time-of-use meter every unit costs the same whatever hour it is
    // used, so storing power to use later saves nothing on its own. The tool
    // has to correct that belief, not quietly trade on it.
    const b = battery('grid_tied');
    const reasons = b.reasonsToBuy.join(' ').toLowerCase();
    expect(reasons).not.toMatch(/peak|cheaper hour|off-?peak|time of use|night rate|tariff hour/);
    expect(b.misconceptions.join(' ')).toMatch(/saves you nothing/);
  });

  it('stops the cashflow when the battery dies, not at the panel horizon', () => {
    const b = battery('grid_tied');
    expect(b.lifeYears[1]).toBeLessThanOrEqual(costs.battery.expectedYears[1]);
    expect(b.cyclesPerYear).toBeGreaterThan(0);
    if (b.paybackYears[1] !== null) {
      expect(b.paybackYears[1]).toBeLessThanOrEqual(Math.floor(b.lifeYears[0]));
    }
  });

  it('still offers one for reliability when it does not pay back on savings', () => {
    // The daytime-heavy household has nowhere to discharge into, so storage
    // earns almost nothing and the sweep leaves it out. solar-costs.json is
    // explicit that a battery pays for itself in outage coverage rather than in
    // bill savings, so it must still be offered, labelled for what it is.
    const sweep = sweepWithStorage(big, { ...inputs, shapes: daytimeHeavyShapes() });
    expect(sweep.best!.capacityKwh).toBe(0);
    expect(sweep.reliabilityOnly).not.toBeNull();
    expect(sweep.reliabilityOnly!.capacityKwh).toBeGreaterThan(0);
    expect(sweep.reliabilityOnly!.battery!.paysBackOnSavings).toBe(false);
    // Offered for reliability, and outage cover is never given a rupee value.
    expect(sweep.reliabilityOnly!.battery!.reasonsToBuy.join(' ')).toMatch(/load shedding/);
    expect(sweep.reliabilityOnly!.battery!.reasonsToBuy.join(' ')).toMatch(
      /does not try to put a rupee figure on it/,
    );
  });

  it('grows the array when storage is added, which is why the sweep is joint', () => {
    // Independent path, where surplus is otherwise thrown away, so storage has
    // the largest effect on what array size is worth buying.
    const sweep = sweepWithStorage(big, { ...inputs, path: 'independent' });
    const at = (kwh: number) => sweep.options.find((o) => o.capacityKwh === kwh);
    expect(at(0)!.kwp).toBeLessThan(at(10)!.kwp);
  });
});

describe('appliances are counted for the month the bill covers', () => {
  const specs = appliancesJson.appliances as unknown as ApplianceSpec[];
  const kwhOf = (id: string, count: number, billMonth: number) =>
    buildBreakdown([{ id, count }], specs, null, { billMonth }).items.find((i) => i.id === id)!;

  it('counts a geyser in June as well as January', () => {
    /* This used to assert the opposite, and the opposite was reported as a
       bug: a household filling in a July bill could add their geyser, watch
       the form take it, and find it contributing nothing. People run geysers
       in July. `season` still says what the thing is usually for and still
       picks the default hours; it no longer decides whether it exists. */
    const june = kwhOf('geyser_electric', 1, 6);
    const january = kwhOf('geyser_electric', 1, 1);
    expect(june.seasonFactor).toBe(1);
    expect(june.monthlyKwh).toBeCloseTo(2000 * 2 * 30 / 1000, 6);
    expect(june.monthlyKwh).toBeCloseTo(january.monthlyKwh, 6);
  });

  it('counts a summer appliance in winter too', () => {
    /* The mirror of the geyser case, and reported the same way. A national
       summer curve cannot tell Karachi in January from Murree in January, and
       when it guessed wrong it did not understate the air conditioner, it
       deleted it and then told the reader their own list did not add up. */
    expect(kwhOf('fan_ceiling_ac', 1, 1).monthlyKwh).toBeGreaterThan(0);
    expect(kwhOf('fan_ceiling_ac', 1, 1).monthlyKwh).toBeCloseTo(
      kwhOf('fan_ceiling_ac', 1, 6).monthlyKwh,
      6,
    );
  });

  it('halves a shoulder month rather than forcing it into one season', () => {
    expect(seasonFactor('summer', 3)).toBe(0.5);
    expect(seasonFactor('winter', 3)).toBe(0.5);
    expect(seasonFactor('all', 3)).toBe(1);
  });

  it('no longer warns that anything was counted as zero', () => {
    /* There is no such thing any more. Nothing the household lists is zeroed,
       so the caveat explaining the zeroing has nothing to explain. */
    const b = buildBreakdown([{ id: 'fan_ceiling_ac', count: 1 }], specs, 300, { billMonth: 1 });
    expect(b.items.map((i) => i.id)).toContain('fan_ceiling_ac');
    expect(b.items[0]!.monthlyKwh).toBeGreaterThan(0);
    expect(b.caveats.join(' ')).not.toMatch(/Counted as zero/i);
  });

  it('rejects a bill month outside 1-12', () => {
    expect(() => seasonFactor('all', 0)).toThrow(RangeError);
    expect(() => seasonFactor('all', 13)).toThrow(RangeError);
  });

  it('scales a simultaneous appliance by the number entered, not by ownership', () => {
    // The form now asks "how many do you run at the same time" for these. A
    // house with six ACs running two gets two ACs' worth, not six.
    const spec = specs.find((s) => s.id === 'ac_1_5ton')!;
    expect(spec.usageModel).toBe('simultaneous');
    const two = kwhOf('ac_1_5ton', 2, 6);
    const six = kwhOf('ac_1_5ton', 6, 6);
    // Read the wattage off the spec rather than repeating it. AC figures are
    // now derived from cooling capacity and EER, so they move whenever the
    // assumed EER is revised; a literal here would fail on a data change that
    // is not a code change.
    expect(two.monthlyKwh).toBeCloseTo((spec.watts * spec.typicalHoursPerDay * 2 * 30) / 1000, 6);
    expect(six.monthlyKwh).toBeCloseTo(two.monthlyKwh * 3, 6);
  });

  it('asks the ownership question only where every unit really runs', () => {
    const byId = new Map(specs.map((s) => [s.id, s.usageModel]));
    for (const id of ['fridge', 'freezer', 'light_led', 'light_tube', 'light_bulb', 'dispenser']) {
      expect(byId.get(id)).toBe('count');
    }
    for (const id of ['ac_1ton', 'fan_ceiling_ac', 'geyser_electric', 'iron', 'tv', 'computer']) {
      expect(byId.get(id)).toBe('simultaneous');
    }
    // No entry may be left untagged, or the form would not know what to ask.
    expect(specs.every((s) => s.usageModel === 'count' || s.usageModel === 'simultaneous')).toBe(true);
  });
});

describe('ceiling fans, now that the wattages are sourced', () => {
  const specs = appliancesJson.appliances as unknown as ApplianceSpec[];
  const byId = new Map(specs.map((s) => [s.id, s]));

  it('offers all three kinds, because the gap between them is the whole point', () => {
    // A single "ceiling fan" row would average a 120 W pre-standard fan with a
    // 48 W DC one and get the biggest lever in a non-AC house badly wrong.
    expect(byId.get('fan_ceiling_old')!.watts).toBe(120);
    expect(byId.get('fan_ceiling_ac')!.watts).toBe(75);
    expect(byId.get('fan_ceiling_dc')!.watts).toBe(48);
  });

  it('makes the old fan the most expensive of the three to run', () => {
    const kwh = (id: string) =>
      buildBreakdown([{ id, count: 4 }], specs, null, { billMonth: 6 }).estimatedMonthlyKwh;
    expect(kwh('fan_ceiling_old')).toBeGreaterThan(kwh('fan_ceiling_ac'));
    expect(kwh('fan_ceiling_ac')).toBeGreaterThan(kwh('fan_ceiling_dc'));
    // The old-to-DC gap across four fans is worth more than a hundred units a
    // month, which is what makes it outrank everything else in such a house.
    expect(kwh('fan_ceiling_old') - kwh('fan_ceiling_dc')).toBeGreaterThan(100);
  });

  it('carries an upgrade path from both older kinds to DC', () => {
    const upgrades = appliancesJson._upgrades as unknown as Upgrade[];
    const pairs = upgrades.map((u) => `${u.from}->${u.to}`);
    expect(pairs).toContain('fan_ceiling_old->fan_ceiling_dc');
    expect(pairs).toContain('fan_ceiling_ac->fan_ceiling_dc');
  });
});

describe('the ranked actions a real household sees', () => {
  const specs = appliancesJson.appliances as unknown as ApplianceSpec[];
  const upgrades = appliancesJson._upgrades as unknown as Upgrade[];
  const ctx = {
    monthlyUnits: 320,
    status: 'unprotected' as const,
    sanctionedLoadKw: 3,
    tariff,
    hasTouMeter: false,
  };

  it('puts the old-fan-to-DC swap top for a household with no air conditioning', () => {
    // The common Pakistani case: fans, lights, a fridge, no AC. This is the
    // household the whole tool exists for, and the fan swap should be the first
    // thing it says.
    const inventory = [
      { id: 'fan_ceiling_old', count: 4 },
      { id: 'light_bulb', count: 3 },
      { id: 'fridge', count: 1 },
      { id: 'tv', count: 1 },
    ];
    const breakdown = buildBreakdown(inventory, specs, 320, { billMonth: 6 });
    const actions = rankedActions(breakdown, upgrades, specs, ctx);
    expect(actions[0].id).toBe('upgrade_fan_ceiling_old_fan_ceiling_dc');
    expect(actions[0].monthlySavingPkr).toBeGreaterThan(0);
    // Four fans, so four fans' worth of cost, and a payback in months rather
    // than years - which is what makes it worth leading with.
    expect(actions[0].costPkr![0]).toBe(6000 * 4);
    expect(actions[0].paybackMonths![1]).toBeLessThan(24);
    expect(actions[0].label).toMatch(/you have 4/);
  });

  it('does not offer the swap to a household that already has DC fans', () => {
    const breakdown = buildBreakdown([{ id: 'fan_ceiling_dc', count: 4 }], specs, 320, {
      billMonth: 6,
    });
    const actions = rankedActions(breakdown, upgrades, specs, ctx);
    expect(actions.map((a) => a.id)).not.toContain('upgrade_fan_ceiling_dc_fan_ceiling_dc');
    expect(actions.every((a) => !a.id.includes('fan_ceiling_dc_fan'))).toBe(true);
  });

  it('offers the inverter swap at every air conditioner size', () => {
    for (const [from, to] of [
      ['ac_1ton', 'ac_1ton_inverter'],
      ['ac_1_5ton', 'ac_1_5ton_inverter'],
      ['ac_2ton', 'ac_2ton_inverter'],
    ]) {
      const breakdown = buildBreakdown([{ id: from, count: 1 }], specs, 600, { billMonth: 6 });
      const actions = rankedActions(breakdown, upgrades, specs, { ...ctx, monthlyUnits: 600 });
      expect(actions.map((a) => a.id), from).toContain(`upgrade_${from}_${to}`);
    }
  });
});

describe('the nameplate override', () => {
  const specs = appliancesJson.appliances as unknown as ApplianceSpec[];
  const upgrades = appliancesJson._upgrades as unknown as Upgrade[];

  it('replaces the derived figure outright rather than averaging with it', () => {
    // The derived AC figures are only as good as the assumed EER. A reading off
    // the unit in front of the household settles that, so it wins outright.
    const derived = buildBreakdown([{ id: 'ac_1_5ton', count: 1 }], specs, null, { billMonth: 6 });
    const measured = buildBreakdown([{ id: 'ac_1_5ton', count: 1, watts: 1400 }], specs, null, {
      billMonth: 6,
    });
    expect(derived.items[0].watts).toBe(specs.find((s) => s.id === 'ac_1_5ton')!.watts);
    expect(derived.items[0].wattsProvenance).toBe('estimated');
    expect(measured.items[0].watts).toBe(1400);
    expect(measured.items[0].wattsProvenance).toBe('measured');
    expect(measured.estimatedMonthlyKwh).toBeLessThan(derived.estimatedMonthlyKwh);
  });

  it('ignores a zero or a negative rather than zeroing the appliance out', () => {
    for (const watts of [0, -50]) {
      const b = buildBreakdown([{ id: 'ac_1_5ton', count: 1, watts }], specs, null, {
        billMonth: 6,
      });
      expect(b.items[0].watts).toBe(specs.find((s) => s.id === 'ac_1_5ton')!.watts);
      expect(b.items[0].wattsProvenance).toBe('estimated');
    }
  });

  it('prices the recommendation off the appliance they actually own', () => {
    // If the saving still used the assumed wattage, a household that gave us a
    // real reading would be quoted a saving for a unit they do not have.
    const ctx = {
      monthlyUnits: 600,
      status: 'unprotected' as const,
      sanctionedLoadKw: 5,
      tariff,
      hasTouMeter: false,
    };
    const swap = (watts?: number) => {
      const inventory = [{ id: 'ac_1_5ton', count: 1, ...(watts ? { watts } : {}) }];
      const breakdown = buildBreakdown(inventory, specs, 600, { billMonth: 6 });
      return rankedActions(breakdown, upgrades, specs, ctx).find(
        (a) => a.id === 'upgrade_ac_1_5ton_ac_1_5ton_inverter',
      )!;
    };
    // A thriftier real unit means less to gain by replacing it, and the tool
    // should say so rather than quoting the saving for the assumed one.
    expect(swap(1400).unitsSavedPerMonth).toBeLessThan(swap().unitsSavedPerMonth);
  });
});

describe('data adapters fail loudly', () => {
  it('rejects an unknown city and names the known ones', () => {
    expect(() => toCityResource(resourceJson, 'Atlantis')).toThrow(/unknown city/);
  });

  it('rejects a generation shape that does not sum to 1', () => {
    expect(() =>
      toLoadShapes({ ...shapesJson, generationShapeNormalised: new Array(24).fill(0.1) }),
    ).toThrow(SolarInputError);
  });

  it('rejects a resource entry without twelve months', () => {
    expect(() =>
      toCityResource({ cities: { X: { monthlyRooftopKwhPerKwp: [1, 2, 3] } } }, 'X'),
    ).toThrow(SolarInputError);
  });
});
