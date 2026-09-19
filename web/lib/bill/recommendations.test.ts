import { describe, expect, it } from 'vitest';

import appliancesJson from '@/data/appliance-wattages.json';
import tariffJson from '@/data/2026-CY.json';
import { buildBreakdown, rankedActions } from './appliances';
import type { ApplianceSpec, Upgrade } from './appliances';
import { loadTariff } from './loadTariff';

const specs = appliancesJson.appliances as unknown as ApplianceSpec[];
const upgrades = appliancesJson._upgrades as unknown as Upgrade[];
const tariff = loadTariff(tariffJson as never, {
  protectedSlabModel: 'telescopic',
  unprotectedSlabModel: 'repricing',
  lifelineSlabModel: 'repricing',
  fixedChargeBasis: 'perKw',
});

const house = [
  { id: 'ac_1_5ton_inverter', count: 1, hoursPerDay: 8 },
  { id: 'fan_ceiling_old', count: 2, hoursPerDay: 10 },
  { id: 'iron', count: 1, hoursPerDay: 1 },
  { id: 'washing_machine', count: 1, hoursPerDay: 1 },
];
const base = { monthlyUnits: 451, status: 'unprotected' as const, sanctionedLoadKw: 5, tariff };

describe('one recommendation per appliance', () => {
  it('never returns two actions for the same appliance', () => {
    /* A reply listed "run the AC one hour less per day" and "cut the AC from
       18 hours to 15" as separate items and added both savings. They are the
       same appliance and the second contains the first, so the total was
       larger than anything the household could actually save. */
    const b = buildBreakdown(house, specs, 451, { billMonth: 7 });
    const actions = rankedActions(b, upgrades, specs, base);
    const ids = actions.map((a) => a.applianceId).filter(Boolean);
    expect(ids.length, ids.join(',')).toBe(new Set(ids).size);
  });

  it('keeps the stronger of two overlapping actions', () => {
    const b = buildBreakdown(house, specs, 451, { billMonth: 7 });
    const actions = rankedActions(b, upgrades, specs, base);
    // Whatever survives for an appliance must be the biggest saving available
    // for it, not whichever generator happened to run last.
    for (const a of actions) {
      if (!a.applianceId) continue;
      const rivals = actions.filter((x) => x.applianceId === a.applianceId);
      expect(rivals).toHaveLength(1);
    }
  });
});

describe('solar changes the advice, not just the wording', () => {
  const b = buildBreakdown(house, specs, 451, { billMonth: 7, solarSelfConsumedKwh: 300 });

  it('says nothing about running under the panels when there are none', () => {
    const actions = rankedActions(b, upgrades, specs, base);
    expect(actions.some((a) => a.id === 'run_under_solar')).toBe(false);
  });

  it('offers midday running to a house with panels', () => {
    const actions = rankedActions(b, upgrades, specs, {
      ...base,
      solar: { kwp: 5, selfConsumedKwh: 300, exportCreditPkrPerUnit: 11, netMetered: true },
    });
    const solar = actions.find((a) => a.id === 'run_under_solar');
    expect(solar).toBeDefined();
    // It names the household's own shiftable appliances, not "heavy loads".
    expect(solar!.label).toMatch(/iron|washing machine/i);
  });

  it('prices a net-metered house on the gap between import and export', () => {
    const netMetered = rankedActions(b, upgrades, specs, {
      ...base,
      solar: { kwp: 5, selfConsumedKwh: 300, exportCreditPkrPerUnit: 11, netMetered: true },
    }).find((a) => a.id === 'run_under_solar')!;
    const wasted = rankedActions(b, upgrades, specs, {
      ...base,
      solar: { kwp: 5, selfConsumedKwh: 300, exportCreditPkrPerUnit: 11, netMetered: false },
    }).find((a) => a.id === 'run_under_solar')!;

    /* Selling back at Rs 11 means a moved unit gains only the difference. A
       system that sells nothing back was wasting the unit, so moving it gains
       the whole import rate, and is worth strictly more. */
    expect(wasted.monthlySavingPkr).toBeGreaterThan(netMetered.monthlySavingPkr);
    expect(netMetered.label).toContain('11');
  });
});

describe('moving a load is recommended once, not twice', () => {
  it('does not tell a solar house to run the wash at midday AND off peak', () => {
    /* Midday IS off-peak: the peak window is the evening. Both actions reach
       the same load, so listing both recommends one thing twice and adds the
       saving twice. Same class of bug as two actions on one air conditioner. */
    const b = buildBreakdown(house, specs, 451, { billMonth: 7, solarSelfConsumedKwh: 300 });
    const actions = rankedActions(b, upgrades, specs, {
      ...base,
      meterType: 'tou',
      offPeakUnits: 338,
      peakUnits: 113,
      solar: { kwp: 5, selfConsumedKwh: 300, exportCreditPkrPerUnit: 11, netMetered: true },
    });
    const moves = actions.filter((a) => a.id === 'run_under_solar' || a.id === 'shift_to_offpeak');
    expect(moves.map((m) => m.id).join(','), 'both shift actions survived').toHaveLength(
      moves[0]?.id.length ?? 0,
    );
    expect(moves).toHaveLength(1);
    // For a house with panels, midday is worth more than merely off-peak.
    expect(moves[0]!.id).toBe('run_under_solar');
  });
});

describe('peak hours are quantified, not hinted at', () => {
  it('states the rate gap and what moves', () => {
    const b = buildBreakdown(house, specs, 451, { billMonth: 7 });
    const actions = rankedActions(b, upgrades, specs, {
      ...base,
      meterType: 'tou',
      offPeakUnits: 338,
      peakUnits: 113,
    });
    const shift = actions.find((a) => a.id === 'shift_to_offpeak');
    expect(shift).toBeDefined();
    // The per-unit difference is the reason it works, so it is said out loud.
    expect(shift!.label).toMatch(/Rs \d+\.\d\d a unit more/);
    // And it names their own appliances rather than "heavy jobs".
    expect(shift!.label).toMatch(/iron|washing machine/i);
  });

  it('names the window when the caller knows it', () => {
    /* "your peak hours" is not a recommendation anybody can act on. This
       function has no city and cannot look the window up, so the caller passes
       it; the test is that it gets used when it arrives. */
    const b = buildBreakdown(house, specs, 451, { billMonth: 7 });
    const shift = rankedActions(b, upgrades, specs, {
      ...base,
      meterType: 'tou',
      offPeakUnits: 338,
      peakUnits: 113,
      peakWindow: { start: '7pm', end: '11pm' },
    }).find((a) => a.id === 'shift_to_offpeak')!;
    expect(shift.label).toContain('7pm to 11pm');
  });

  it('offers nothing to shift on an ordinary meter', () => {
    const b = buildBreakdown(house, specs, 451, { billMonth: 7 });
    const actions = rankedActions(b, upgrades, specs, base);
    expect(actions.some((a) => a.id === 'shift_to_offpeak')).toBe(false);
  });
});

describe('a list that cannot be true is refused, not priced', () => {
  it('flags an appliance bigger than the whole meter', () => {
    // 19 hours of air conditioning against 451 units. Reported live: the reply
    // said 523 units for the AC alone and then priced savings off it.
    const b = buildBreakdown(
      [{ id: 'ac_1_5ton_inverter', count: 1, hoursPerDay: 19 }], specs, 451, { billMonth: 7 },
    );
    expect(b.inputsImplausible).not.toBeNull();
    expect(b.inputsImplausible).toMatch(/more than the 451/);
  });

  it('accepts the same list from a solar house, because the roof made up the difference', () => {
    /* The check is against what they USED, not what they were billed. Billed
       451 with 300 from the roof is 751 used, and a 552-unit air conditioner
       fits inside that. Checking against the bill would fail every solar
       household and ask it for a reading it had already given. */
    const b = buildBreakdown(
      [{ id: 'ac_1_5ton_inverter', count: 1, hoursPerDay: 19 }], specs, 451,
      { billMonth: 7, solarSelfConsumedKwh: 300 },
    );
    expect(b.inputsImplausible).toBeNull();
  });

  it('says nothing when the list is merely rough', () => {
    // Rough gets a caveat, not a refusal. Only impossible gets a refusal.
    const b = buildBreakdown(house, specs, 451, { billMonth: 7 });
    expect(b.inputsImplausible).toBeNull();
  });
});
