import { describe, expect, it } from 'vitest';

import tariffJson from '@/data/2026-CY.json';
import appliancesJson from '@/data/appliance-wattages.json';
import resourceJson from '@/data/solar-resource.json';
import shapesJson from '@/data/household-load-shape.json';
import costsJson from '@/data/solar-costs.json';

import { loadTariff } from './loadTariff';
import {
  blendedTouRate,
  computeTariffCharges,
  marginalUnitCost,
  savingFromReducingUnits,
  slabHeadroom,
  touSplit,
} from './rateEngine';
import { buildBreakdown, rankedActions } from './appliances';
import type { ApplianceSpec, Upgrade } from './appliances';
import { TariffNotApplicableError } from './types';
import {
  defaultCityFor,
  normaliseDisco,
  parseTariffCode,
  reconcile,
  splitRegisters,
} from './tariffCode';
import { EXTRACTION_SCHEMA, interpret, validateExtraction } from '../chat/photo';
import { assessBattery } from '../solar/battery';
import { adviseSolar } from '../solar/solarAdvisor';
import { toCityResource, toLoadShapes, toSolarCosts } from '../solar/loadSolarData';
import type { AdvisorInputs, Household } from '../solar/types';

const tariff = loadTariff(tariffJson, {
  protectedSlabModel: 'telescopic',
  unprotectedSlabModel: 'repricing',
  lifelineSlabModel: 'repricing',
  fixedChargeBasis: 'perKw',
});

/**
 * THE GROUND TRUTH.
 *
 * A LESCO bill, JUL 2026, tariff A-1b(03)T, SAN LOAD 5, MDI 2.501, two meter
 * rows of 338 and 113 units. The extractor reported it as single phase,
 * non-TOU, 338 units, in Abbottabad. All four were wrong on a sharp, fully
 * legible photo, so none of it was an image-quality problem.
 */
const GROUND_TRUTH = {
  tariffCode: 'A-1b(03)T',
  sanctionedLoadKw: 5,
  mdiKw: 2.501,
  offPeak: 338,
  peak: 113,
  total: 451,
  disco: 'LAHORE ELECTRIC SUPPLY COMPANY',
};

/* -------------------------------------------------------------------------- */
/* 1. The tariff code carries the phase and the meter type                     */
/* -------------------------------------------------------------------------- */

describe('1. the tariff code is read, not inferred', () => {
  it('decodes A-1b(03)T as three phase and time of use', () => {
    const r = parseTariffCode(GROUND_TRUTH.tariffCode);
    expect(r.connectionPhase).toBe('three');
    expect(r.meterType).toBe('tou');
    expect(r.internallyInconsistent).toBe(false);
  });

  it('decodes A-1a(01) as single phase and ordinary metering', () => {
    const r = parseTariffCode('A-1a(01)');
    expect(r.connectionPhase).toBe('single');
    expect(r.meterType).toBe('standard');
  });

  it('tolerates the separators real bills use', () => {
    for (const code of ['A-1B(03)T', 'a1b(03)t', ' A-1b (03) T ', 'A1B-03-T']) {
      const r = parseTariffCode(code);
      expect(r.connectionPhase, code).toBe('three');
      expect(r.meterType, code).toBe('tou');
    }
  });

  it('returns unknown rather than guessing when it cannot read the code', () => {
    for (const bad of [null, undefined, '', 'A-2(01)', 'garbage']) {
      const r = parseTariffCode(bad);
      expect(r.connectionPhase, String(bad)).toBe('unknown');
      expect(r.meterType, String(bad)).toBeNull();
    }
  });

  it('flags a code that disagrees with itself', () => {
    // The trailing T is described as CONFIRMING the letter, so an A-1a code
    // carrying one means one of the two was misread.
    expect(parseTariffCode('A-1a(01)T').internallyInconsistent).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/* 2. Two registers sum                                                        */
/* -------------------------------------------------------------------------- */

describe('2. two meter registers sum to the month', () => {
  it('yields 451 for the ground-truth bill, not 338', () => {
    // The old extractor took row one as the total, so every figure downstream
    // was computed for a household a quarter smaller than the real one.
    const split = splitRegisters(
      [{ units: GROUND_TRUTH.offPeak }, { units: GROUND_TRUTH.peak }],
      'tou',
    );
    expect(split.totalUnits).toBe(451);
    expect(split.offPeakUnits).toBe(338);
    expect(split.peakUnits).toBe(113);
  });

  it('does not sort the rows, because order carries the meaning', () => {
    // A household that runs mostly in the evening prints the SMALLER figure
    // first. Sorting by size would silently invert peak and off-peak for
    // exactly the household the split matters most to.
    const split = splitRegisters([{ units: 90 }, { units: 400 }], 'tou');
    expect(split.offPeakUnits).toBe(90);
    expect(split.peakUnits).toBe(400);
  });

  it('leaves the split null on an ordinary meter', () => {
    const split = splitRegisters([{ units: 271 }], 'standard');
    expect(split.totalUnits).toBe(271);
    expect(split.offPeakUnits).toBeNull();
  });
});

/* -------------------------------------------------------------------------- */
/* 3. Contradictions surface                                                   */
/* -------------------------------------------------------------------------- */

describe('3. a register count that contradicts the code surfaces', () => {
  it('does not silently resolve two registers under an A-1a code', () => {
    const r = reconcile(parseTariffCode('A-1a(01)'), 2);
    expect(r.needsUser).toBe(true);
    expect(r.conflicts.join(' ')).toMatch(/two meter rows/i);
  });

  it('does not silently resolve one register under an A-1b code', () => {
    const r = reconcile(parseTariffCode('A-1b(03)T'), 1);
    expect(r.needsUser).toBe(true);
    expect(r.conflicts.join(' ')).toMatch(/only one meter row/i);
  });

  it('asks the user when the code could not be read at all', () => {
    const r = reconcile(parseTariffCode(null), 1);
    expect(r.needsUser).toBe(true);
    expect(r.conflicts.join(' ')).toMatch(/could not read the TARIFF code/i);
  });

  it('stays quiet when the bill agrees with itself', () => {
    expect(reconcile(parseTariffCode('A-1b(03)T'), 2).needsUser).toBe(false);
    expect(reconcile(parseTariffCode('A-1a(01)'), 1).needsUser).toBe(false);
  });
});

/* -------------------------------------------------------------------------- */
/* 4 and 5. City, and what is never extracted                                  */
/* -------------------------------------------------------------------------- */

describe('4. the city comes from the DISCO', () => {
  it('defaults a LESCO bill to Lahore and never to Abbottabad', () => {
    // The extractor read LAHORE ELECTRIC SUPPLY COMPANY and returned
    // Abbottabad, which is PESCO territory about 400 km away. City drives the
    // solar resource, so that is not cosmetic.
    expect(defaultCityFor(GROUND_TRUTH.disco)).toBe('Lahore');
    expect(defaultCityFor('LESCO')).toBe('Lahore');
    expect(defaultCityFor(GROUND_TRUTH.disco)).not.toBe('Abbottabad');
  });

  it('maps every DISCO in the table', () => {
    expect(defaultCityFor('MEPCO')).toBe('Multan');
    expect(defaultCityFor('PESHAWAR ELECTRIC SUPPLY COMPANY')).toBe('Peshawar');
    expect(defaultCityFor('K-Electric')).toBe('Karachi');
    expect(normaliseDisco('GUJRANWALA ELECTRIC POWER COMPANY')).toBe('GEPCO');
  });

  it('leaves the dropdown unselected rather than guessing', () => {
    // Honest, and better than defaulting to Lahore and being quietly wrong for
    // everyone outside Punjab.
    expect(defaultCityFor(null)).toBeNull();
    expect(defaultCityFor('SOME OTHER COMPANY')).toBeNull();
  });
});

describe('5. locality never enters the schema', () => {
  it('has no address, sub-division or division field anywhere', () => {
    // A field that does not exist cannot leak. Sub-division and division are
    // coarser than an address and still narrow a household down, and none of it
    // is needed once the DISCO is known.
    const serialised = JSON.stringify(EXTRACTION_SCHEMA).toLowerCase();
    for (const banned of ['address', 'subdivision', 'sub-division', 'division', 'consumername', 'reference']) {
      expect(serialised, banned).not.toContain(banned);
    }
    const keys = Object.keys(EXTRACTION_SCHEMA.properties);
    expect(keys.sort()).toEqual(
      [
        'billMonth',
        'disco',
        'history',
        'mdiKw',
        'meterRegisters',
        'sanctionedLoadKw',
        'tariffCode',
        'totalPayablePkr',
      ].sort(),
    );
  });

  it('drops any locality the model volunteers anyway', () => {
    const x = validateExtraction({
      tariffCode: 'A-1b(03)T',
      address: '12 Some Street, Model Town',
      subDivision: 'Model Town SD',
      meterRegisters: [{ units: 338 }, { units: 113 }],
    });
    expect(JSON.stringify(x)).not.toMatch(/Some Street|Model Town/);
  });
});

describe('the whole reading, end to end', () => {
  it('turns the ground-truth transcription into the right interpretation', () => {
    const reading = interpret(
      validateExtraction({
        tariffCode: GROUND_TRUTH.tariffCode,
        meterRegisters: [{ units: GROUND_TRUTH.offPeak }, { units: GROUND_TRUTH.peak }],
        mdiKw: GROUND_TRUTH.mdiKw,
        sanctionedLoadKw: GROUND_TRUTH.sanctionedLoadKw,
        billMonth: 7,
        disco: GROUND_TRUTH.disco,
        totalPayablePkr: null,
        history: [],
      }),
    );
    // All four of the original failures, fixed.
    expect(reading.connectionPhase).toBe('three');
    expect(reading.meterType).toBe('tou');
    expect(reading.totalUnits).toBe(451);
    expect(reading.defaultCity).toBe('Lahore');
    expect(reading.needsUser).toBe(false);
    expect(reading.extraction.mdiKw).toBe(2.501);
  });
});

/* -------------------------------------------------------------------------- */
/* 6. The charges reproduce the bill                                           */
/* -------------------------------------------------------------------------- */

const touInput = {
  units: GROUND_TRUTH.total,
  status: 'unprotected' as const,
  sanctionedLoadKw: GROUND_TRUTH.sanctionedLoadKw,
  tariff,
  meterType: 'tou' as const,
  offPeakUnits: GROUND_TRUTH.offPeak,
  peakUnits: GROUND_TRUTH.peak,
  mdiKw: GROUND_TRUTH.mdiKw,
};

describe('6. time-of-use charges reproduce the ground-truth bill', () => {
  const charges = computeTariffCharges(touInput);

  it('prices each half at its own rate', () => {
    expect(charges.tou!.offPeakChargePkr).toBeCloseTo(11671.14, 2);
    expect(charges.tou!.peakChargePkr).toBeCloseTo(5294.05, 2);
  });

  it('gets the energy charge exactly', () => {
    expect(charges.energyChargePkr).toBeCloseTo(16965.19, 2);
  });

  it('gets the fixed charge exactly, from demand rather than consumption', () => {
    // 675 x max(0.5 x 5, 2.501) = 675 x 2.501 = 1688.17. The same connection's
    // April bill printed FIX CHARGES 1688, which is what turns this rule from
    // plausible into confirmed. It is a completely different basis from the
    // per-kW slab rule settled earlier, and both are now confirmed on paper.
    expect(charges.tou!.billedDemandKw).toBeCloseTo(2.501, 3);
    expect(charges.fixedChargePkr).toBeCloseTo(1688.17, 2);
  });

  it('uses half the sanctioned load when the MDI is lower', () => {
    const quiet = computeTariffCharges({ ...touInput, mdiKw: 1.2 });
    expect(quiet.tou!.billedDemandKw).toBeCloseTo(2.5, 3);
  });

  it('has no band, no slab model and no protected status', () => {
    expect(charges.bandIndex).toBeNull();
    expect(charges.slabModel).toBeNull();
    expect(charges.protectedStatusBreached).toBe(false);
    expect(charges.meterType).toBe('tou');
  });

  it('refuses a single total, because the two halves cost different amounts', () => {
    expect(() =>
      computeTariffCharges({ ...touInput, offPeakUnits: undefined, peakUnits: undefined }),
    ).toThrow(TariffNotApplicableError);
  });
});

/* -------------------------------------------------------------------------- */
/* 7 and 8. No ladder, no cliff                                                */
/* -------------------------------------------------------------------------- */

describe('7. slabHeadroom refuses for a time-of-use household', () => {
  it('throws rather than returning a band', () => {
    // Returning a plausible band would be the worst option available: it is the
    // figure the page shouts loudest about, and for this household it would be
    // about a ladder that does not exist.
    expect(() => slabHeadroom(touInput)).toThrow(TariffNotApplicableError);
    expect(() => slabHeadroom(touInput)).toThrow(/no slabs/i);
  });

  it('still works for an ordinary meter', () => {
    const h = slabHeadroom({ ...touInput, meterType: 'standard' });
    expect(h.statusApplied).toBe('unprotected');
  });
});

describe('8. a TOU household never sees the cliff or protected status', () => {
  const charges = computeTariffCharges(touInput);

  it('says nothing about a threshold or protected status', () => {
    const text = charges.caveats.join(' ');
    expect(text).not.toMatch(/protected threshold|protected status.{0,20}lost/i);
    expect(text).toMatch(/no slabs and no protected status/i);
  });

  it('is unaffected by crossing 200 units', () => {
    // 451 units would be deep into the unprotected table on a standard meter.
    // Here it changes nothing, because there is nothing to change.
    const small = computeTariffCharges({ ...touInput, offPeakUnits: 100, peakUnits: 50, units: 150 });
    const rate = (c: ReturnType<typeof computeTariffCharges>) =>
      c.tou!.offPeakRatePerUnit;
    expect(rate(small)).toBe(rate(charges));
    expect(small.protectedStatusBreached).toBe(false);
  });

  it('even when the household believes it is protected', () => {
    const asProtected = computeTariffCharges({ ...touInput, status: 'protected' });
    expect(asProtected.protectedStatusBreached).toBe(false);
    expect(asProtected.statusApplied).toBe('protected');
    expect(asProtected.energyChargePkr).toBeCloseTo(16965.19, 2);
  });
});

/* -------------------------------------------------------------------------- */
/* 9. The shift lever, with its limit                                          */
/* -------------------------------------------------------------------------- */

describe('9. time-shift advice states a value and never a clock time', () => {
  const split = touSplit(touInput);

  it('prices a shifted unit at the gap between the two rates', () => {
    expect(split.shiftValuePkrPerUnit).toBeCloseTo(12.32, 2);
  });

  it('reports the household own observed split', () => {
    expect(split.offPeakShare).toBeCloseTo(0.7494, 3);
    expect(split.peakShare).toBeCloseTo(0.2506, 3);
  });

  it('blends the household own rate at 37.62', () => {
    expect(split.blendedRatePkrPerUnit).toBeCloseTo(37.62, 2);
    expect(blendedTouRate(touInput)).toBeCloseTo(37.62, 2);
  });

  it('names no hour itself, but no longer calls the window unknowable', () => {
    /* Two different claims, and only one of them survived.
       This function has no city, and the window differs between the ex-WAPDA
       table and K-Electric's, so a time stated HERE would carry the engine's
       authority while being wrong for Karachi. That still holds.
       What does not hold any more is "nobody can tell you": PITC publishes the
       schedule, peakHourWindows serves it with its source, and the caveat used
       to send the household away to ring their DISCO for a figure we have. */
    const text = split.caveats.join(' ');
    expect(text).not.toMatch(/\d\s*(am|pm)|\d{1,2}:\d{2}|between \d/i);
    expect(text).not.toMatch(/we will not tell you|ask your disco for your own window/i);
    expect(text).toMatch(/published/i);
  });

  it('the ranked action names no hour either', () => {
    const specs = appliancesJson.appliances as unknown as ApplianceSpec[];
    const upgrades = appliancesJson._upgrades as unknown as Upgrade[];
    const breakdown = buildBreakdown([{ id: 'ac_1_5ton', count: 1 }], specs, 451, { billMonth: 7 });
    const actions = rankedActions(breakdown, upgrades, specs, {
      monthlyUnits: 451,
      status: 'unprotected',
      sanctionedLoadKw: 5,
      tariff,
      meterType: 'tou',
      offPeakUnits: 338,
      peakUnits: 113,
      mdiKw: 2.501,
    });
    const shift = actions.find((a) => a.id === 'shift_to_offpeak')!;
    expect(shift).toBeDefined();
    expect(shift.monthlySavingPkr).toBeGreaterThan(0);
    /* The engine still names no hour, and that has not softened: it has no
       city, the windows are per-DISCO, and a time invented here would carry
       the engine's authority. */
    expect(shift.label).not.toMatch(/\d\s*(am|pm)|\d{1,2}:\d{2}|evening peak hours\b/i);

    /* What it no longer does is slam the door. The label used to end "ask your
       DISCO when your peak window is - we will not guess it", written when
       nothing in the system could say. peakHourWindows can now give a tentative
       window with its sources, so that sentence had started contradicting the
       assistant inside a single reply: ranking the action and refusing to say
       when, in the same breath. The deferral moved to the tool, which is where
       the caveats and the sources live - see the peak-hours tests in
       lib/chat/tools.test.ts. */
    expect(shift.label).not.toMatch(/will not guess/i);
  });

  it('refuses the split for an ordinary meter', () => {
    expect(() => touSplit({ ...touInput, meterType: 'standard' })).toThrow(TariffNotApplicableError);
  });
});

describe('a saved unit is valued at the household own blend', () => {
  it('does not try to difference bands that do not exist', () => {
    expect(savingFromReducingUnits(touInput, 10)).toBeCloseTo(376.2, 1);
    expect(marginalUnitCost(touInput)).toBeCloseTo(37.62, 2);
  });
});

/* -------------------------------------------------------------------------- */
/* 10. Solar and batteries                                                     */
/* -------------------------------------------------------------------------- */

describe('10. solar and batteries move in opposite directions for TOU', () => {
  const advisorInputs: AdvisorInputs = {
    tariff,
    resource: toCityResource(resourceJson, 'Lahore'),
    shapes: toLoadShapes(shapesJson),
    costs: toSolarCosts(costsJson),
    slabModelPolicy: 'repricing',
  };
  const base: Household = {
    city: 'Lahore',
    monthlyUnits: 451,
    status: 'unprotected',
    sanctionedLoadKw: 5,
    occupancy: 'someone_home',
    connectionPhase: 'three',
  };
  const touHousehold: Household = {
    ...base,
    meterType: 'tou',
    offPeakUnits: 338,
    peakUnits: 113,
    mdiKw: 2.501,
  };

  it('values self-consumption at the off-peak rate, so solar is worth LESS', () => {
    // Generation is entirely in daylight, and daylight is off-peak. A unit
    // displaced on site is worth Rs 34.53, not a slab marginal rate that can
    // reach Rs 47.20.
    const standard = adviseSolar(base, advisorInputs);
    const tou = adviseSolar(touHousehold, advisorInputs);
    const at = (a: typeof standard, kwp: number) => a.sizes.find((s) => s.kwp === kwp)!;
    const size = tou.sizes[0].kwp;
    expect(at(tou, size).annualBillSavingPkr).toBeLessThan(at(standard, size).annualBillSavingPkr);
    // And the off-peak rate times what the house absorbs. Compared as a ratio
    // rather than exactly: both figures are rounded before they are reported,
    // so an exact match would be asserting the rounding rather than the rule.
    const s = at(tou, size);
    const expected = s.annualSelfConsumedKwh * tariff.timeOfUse.offPeakRatePerUnit;
    expect(Math.abs(s.annualBillSavingPkr - expected) / expected).toBeLessThan(0.001);
  });

  it('values a battery at the PEAK rate, the widest spread in the model', () => {
    // Charge from daytime surplus at Rs 34.53, discharge into the evening at
    // Rs 46.85. Against an Rs 11 export credit that is a Rs 35.85 spread.
    const arg = (h: Household) => ({
      household: h,
      inputs: { ...advisorInputs, path: 'grid_tied' as const },
      kwp: 5,
      capacityKwh: 10,
      path: 'grid_tied' as const,
    });
    const standard = assessBattery(arg(base))!;
    const tou = assessBattery(arg(touHousehold))!;
    expect(tou.valuePerKwhCycledPkr).toBeGreaterThan(standard.valuePerKwhCycledPkr);
    expect(tou.annualValuePkr).toBeGreaterThan(standard.annualValuePkr);
    for (const m of tou.monthly) {
      expect(m.marginalRatePkrPerUnit).toBeCloseTo(tariff.timeOfUse.peakRatePerUnit, 6);
    }
  });
});
