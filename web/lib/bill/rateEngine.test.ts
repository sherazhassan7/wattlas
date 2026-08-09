import { describe, expect, it } from 'vitest';
import tariffJson from '@/data/2026-CY.json';
import { loadTariff, type TariffLoadOptions } from './loadTariff';
import {
  computeTariffCharges,
  costOfNextUnits,
  effectiveRate,
  marginalUnitCost,
  savingFromReducingUnits,
  slabHeadroom,
} from './rateEngine';
import { TariffRuleUnresolvedError, type SlabModel } from './types';

const BASE: Omit<TariffLoadOptions, 'unprotectedSlabModel' | 'lifelineSlabModel'> = {
  protectedSlabModel: 'telescopic', // SoT: "benefit of one previous slab". STILL UNVERIFIED.
  // SETTLED from a real itemised LESCO bill: MAY 2026, A-1a(01), 3 kW sanctioned
  // load, 271 units. Printed FIX CHARGES were Rs 1,050 = Rs 350 x 3 kW, and
  // Rs 350 is the 201-300 band figure. The note at
  // domestic.fixedChargeBasis.residentialNonTou claiming a flat per-consumer
  // charge is wrong; the key name fixedChargePerKwPerMonth was right.
  fixedChargeBasis: 'perKw',
};

const build = (model: SlabModel) =>
  loadTariff(tariffJson, { ...BASE, unprotectedSlabModel: model, lifelineSlabModel: model });

const LOAD_KW = 3;
const charges = (units: number, status: 'lifeline' | 'protected' | 'unprotected', model: SlabModel) =>
  computeTariffCharges({ units, status, sanctionedLoadKw: LOAD_KW, tariff: build(model) });

describe('protected slab table', () => {
  it.each([
    [1, 10.54],
    [100, 1054],
    [101, 1054 + 13.01],
    [200, 1054 + 1301],
  ])('telescopic energy charge at %i units is %f', (units, expected) => {
    expect(charges(units, 'protected', 'telescopic').energyChargePkr).toBeCloseTo(expected, 2);
  });

  it('applies the band fixed charge, scaled by sanctioned load', () => {
    // LOAD_KW = 3, and the basis is per kW per the itemised MAY 2026 bill.
    expect(charges(100, 'protected', 'telescopic').fixedChargePkr).toBe(200 * LOAD_KW);
    expect(charges(101, 'protected', 'telescopic').fixedChargePkr).toBe(300 * LOAD_KW);
  });

  it('charges nothing at zero units', () => {
    const r = charges(0, 'protected', 'telescopic');
    expect(r.subtotalBeforeLeviesPkr).toBe(0);
    expect(r.lines).toHaveLength(0);
  });
});

describe('the 200-unit protected cliff', () => {
  it.each(['telescopic', 'repricing'] as const)(
    'reprices the whole month on the unprotected table under %s',
    (model) => {
      const at200 = charges(200, 'protected', model);
      const at201 = charges(201, 'protected', model);

      expect(at200.statusApplied).toBe('protected');
      expect(at200.protectedStatusBreached).toBe(false);
      expect(at201.statusApplied).toBe('unprotected');
      expect(at201.protectedStatusBreached).toBe(true);

      const oneUnit = at201.subtotalBeforeLeviesPkr - at200.subtotalBeforeLeviesPkr;
      // Survives both interpretations. This is the headline number and it is robust.
      expect(oneUnit).toBeGreaterThan(2500);
    },
  );

  it('costs Rs 4,448 for one unit on the settled interpretation', () => {
    const step = (m: SlabModel) =>
      charges(201, 'protected', m).subtotalBeforeLeviesPkr - charges(200, 'protected', m).subtotalBeforeLeviesPkr;
    // At 3 kW sanctioned load, per-kW fixed charges. Repricing is the settled
    // reading of the unprotected table; telescopic is kept for comparison only.
    expect(step('repricing')).toBeCloseTo(4448.1, 1);
    expect(step('telescopic')).toBeCloseTo(2963.1, 1);
  });

  it('never claims a lookback duration', () => {
    const c = charges(201, 'protected', 'repricing');
    expect(c.caveats.join(' ')).toContain('UNRESOLVED');
    expect(c.caveats.join(' ')).not.toMatch(/six months|6 months/i);
  });
});

describe('unprotected boundaries, one unit either side', () => {
  const boundaries = [100, 200, 300, 400, 500, 600, 700];

  it.each(boundaries)('telescopic marginal cost at %i is the next band rate', (b) => {
    const cost = costOfNextUnits(
      { units: b, status: 'unprotected', sanctionedLoadKw: LOAD_KW, tariff: build('telescopic') },
      1,
    );
    const nextRate = charges(b + 1, 'unprotected', 'telescopic').lines.at(-1)!.ratePerUnit;
    const fixedStep =
      charges(b + 1, 'unprotected', 'telescopic').fixedChargePkr -
      charges(b, 'unprotected', 'telescopic').fixedChargePkr;
    expect(cost).toBeCloseTo(nextRate + fixedStep, 2);
  });

  it.each(boundaries)('repricing marginal cost at %i is far larger than the band rate', (b) => {
    const cost = costOfNextUnits(
      { units: b, status: 'unprotected', sanctionedLoadKw: LOAD_KW, tariff: build('repricing') },
      1,
    );
    expect(cost).toBeGreaterThan(600);
  });

  it('mid-band marginal cost equals the band rate under both models', () => {
    for (const model of ['telescopic', 'repricing'] as const) {
      const cost = costOfNextUnits(
        { units: 250, status: 'unprotected', sanctionedLoadKw: LOAD_KW, tariff: build(model) },
        1,
      );
      expect(cost).toBeCloseTo(33.1, 2);
    }
  });

  it('prices the open-ended top band without a ceiling', () => {
    expect(charges(1000, 'unprotected', 'repricing').energyChargePkr).toBeCloseTo(47200, 2);
    expect(charges(1000, 'unprotected', 'telescopic').energyChargePkr).toBeGreaterThan(0);
  });
});

describe('savingFromReducingUnits', () => {
  it('captures slab descent rather than a flat marginal rate', () => {
    const input = { units: 210, status: 'unprotected' as const, sanctionedLoadKw: LOAD_KW, tariff: build('repricing') };
    const saving = savingFromReducingUnits(input, 10);
    // Dropping 210 -> 200 moves the whole month from Rs 33.10 to Rs 28.91.
    expect(saving).toBeCloseTo(210 * 33.1 + 350 * LOAD_KW - (200 * 28.91 + 300 * LOAD_KW), 2);
    expect(saving).toBeGreaterThan(10 * 33.1);
  });

  it('never returns a negative saving', () => {
    for (const u of [1, 50, 199, 201, 400, 800]) {
      const input = { units: u, status: 'unprotected' as const, sanctionedLoadKw: LOAD_KW, tariff: build('telescopic') };
      expect(savingFromReducingUnits(input, 1)).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('slabHeadroom', () => {
  it('flags the protected threshold as a cliff, not an ordinary boundary', () => {
    const h = slabHeadroom({
      units: 180,
      status: 'protected',
      sanctionedLoadKw: LOAD_KW,
      tariff: build('repricing'),
      daysElapsed: 20,
      daysInCycle: 30,
    });
    expect(h.nextBoundaryUnits).toBe(200);
    expect(h.unitsToBoundary).toBe(20);
    expect(h.isProtectedCliff).toBe(true);
    expect(h.dailyBudgetToStayUnder).toBeCloseTo(2, 6);
    expect(h.projectedCycleUnits).toBeCloseTo(270, 6);
    expect(h.costOfCrossingPkr).toBeGreaterThan(2500);
  });

  it('does not flag an ordinary unprotected boundary as a cliff', () => {
    const h = slabHeadroom({
      units: 280,
      status: 'unprotected',
      sanctionedLoadKw: LOAD_KW,
      tariff: build('repricing'),
    });
    expect(h.nextBoundaryUnits).toBe(300);
    expect(h.isProtectedCliff).toBe(false);
  });

  it('returns nulls in the open-ended top band', () => {
    const h = slabHeadroom({
      units: 900,
      status: 'unprotected',
      sanctionedLoadKw: LOAD_KW,
      tariff: build('telescopic'),
    });
    expect(h.nextBoundaryUnits).toBeNull();
    expect(h.costOfCrossingPkr).toBeNull();
  });
});

describe('refusals and guards', () => {
  it('refuses a lifeline consumer above the lifeline ceiling instead of guessing', () => {
    expect(() => charges(150, 'lifeline', 'repricing')).toThrow(TariffRuleUnresolvedError);
  });

  it('prices lifeline inside the ceiling', () => {
    expect(charges(50, 'lifeline', 'repricing').energyChargePkr).toBeCloseTo(197.5, 2);
    expect(charges(51, 'lifeline', 'repricing').energyChargePkr).toBeCloseTo(394.74, 2);
  });

  it('rejects fractional and negative units', () => {
    expect(() => charges(100.5, 'protected', 'telescopic')).toThrow(RangeError);
    expect(() => charges(-1, 'protected', 'telescopic')).toThrow(RangeError);
  });

  it('always carries the levies-excluded caveat', () => {
    expect(charges(150, 'protected', 'telescopic').caveats[0]).toContain('not a bill total');
  });
});

describe('effectiveRate', () => {
  it('is measured, not derived', () => {
    const r = effectiveRate(320, 14_500);
    expect(r.effectiveRatePkrPerUnit).toBeCloseTo(45.3125, 4);
    expect(r.provenance).toBe('measured');
  });

  it('rejects zero units', () => {
    expect(() => effectiveRate(0, 100)).toThrow(RangeError);
  });
});

/**
 * FIXTURES FOR REAL BILLS.
 *
 * When the 10-12 bills arrive, add one case per bill here: printed units,
 * printed energy charge, printed fixed charge, status, sanctioned load.
 * Whichever slab model reproduces the printed ENERGY CHARGE across all
 * unprotected bills above 200 units is the correct one. Set it once in
 * `loadTariff` options and delete the loser.
 *
 * Compare energy charge only, never the bill total. The engine excludes the
 * tax layer by design.
 */
describe('real bill fixtures', () => {
  /**
   * SETTLED. LESCO, MAY 2026, tariff A-1a(01), sanctioned load 3 kW, 271 units.
   *
   * The old-format bill prints its own arithmetic under BILL CALCULATION:
   *
   *     GOP Tariff x Units      33.100 x 271
   *     COST OF ELECTRICITY     8,970
   *
   * Rs 33.100 is the 201-300 unprotected band rate and it is applied to all
   * 271 units. Telescopic pricing would have printed 7,485.10. This is not an
   * inference from a reconciliation; it is the formula the DISCO prints.
   */
  const LESCO_MAY26 = {
    units: 271,
    status: 'unprotected' as const,
    sanctionedLoadKw: 3,
    printedCostOfElectricity: 8970,
    printedFixedCharges: 1050,
  };

  it('reproduces the printed cost of electricity under repricing only', () => {
    const charges = (m: SlabModel) =>
      computeTariffCharges({
        units: LESCO_MAY26.units,
        status: LESCO_MAY26.status,
        sanctionedLoadKw: LESCO_MAY26.sanctionedLoadKw,
        tariff: build(m),
      }).energyChargePkr;

    expect(charges('repricing')).toBeCloseTo(LESCO_MAY26.printedCostOfElectricity, 0);
    expect(charges('telescopic')).not.toBeCloseTo(LESCO_MAY26.printedCostOfElectricity, 0);
  });

  it('reproduces the printed fixed charge only on a per-kW basis', () => {
    const fixed = (basis: 'perKw' | 'perConsumer') =>
      computeTariffCharges({
        units: LESCO_MAY26.units,
        status: LESCO_MAY26.status,
        sanctionedLoadKw: LESCO_MAY26.sanctionedLoadKw,
        tariff: loadTariff(tariffJson, {
          ...BASE,
          fixedChargeBasis: basis,
          unprotectedSlabModel: 'repricing',
          lifelineSlabModel: 'repricing',
        }),
      }).fixedChargePkr;

    expect(fixed('perKw')).toBe(LESCO_MAY26.printedFixedCharges);
    expect(fixed('perConsumer')).not.toBe(LESCO_MAY26.printedFixedCharges);
  });

  /**
   * STILL OPEN: whether the protected table is telescopic or repricing.
   *
   * Twelve months of history on this same meter were checked. They cannot
   * settle it. The BILL column in bill history is total payable including
   * arrears and fuel price adjustment, and this account carries Rs 14,236 of
   * arrears, so the implied all-in rate swings between Rs 21.9 and Rs 60.7 per
   * unit across months of similar consumption. Only an itemised current-month
   * bill can be reconciled.
   *
   * What is needed: one OLD-FORMAT bill, with the LESCO CHARGES block and the
   * BILL CALCULATION box, from a household under 200 units in protected status.
   */
  it.skip('protected slab model, awaiting an itemised protected bill', () => {});
});

