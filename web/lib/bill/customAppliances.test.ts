import { describe, expect, it } from 'vitest';

import appliancesJson from '@/data/appliance-wattages.json';
import { buildBreakdown, rankedActions } from './appliances';
import type { ApplianceSpec, Upgrade } from './appliances';
import { sanitiseCustom, withCustom, expandCustom, isCustomId } from './customAppliances';
import { loadTariff } from './loadTariff';
import tariffJson from '@/data/2026-CY.json';

const specs = appliancesJson.appliances as unknown as ApplianceSpec[];
const upgrades = appliancesJson._upgrades as unknown as Upgrade[];

const sewing = {
  name: 'Sewing machine', watts: 400, count: 2, hoursPerDay: 5, when: 'day' as const,
};

/**
 * The catalogue misses plenty, and what it misses is often the thing the
 * household most wants counted. These prove the household's own entries reach
 * every place a catalogue appliance reaches, because a feature that lands in
 * the breakdown but not the savings is worse than no feature.
 */
describe('an appliance the household typed in is an appliance', () => {
  it('reaches the units total and the breakdown', () => {
    const b = buildBreakdown(
      ...(() => {
        const m = withCustom([], specs, [sewing]);
        return [m.inventory, m.specs] as const;
      })(),
      500,
      { billMonth: 7 },
    );
    const row = b.items.find((i) => i.label === 'Sewing machine');
    expect(row).toBeDefined();
    // 400 W x 5 h x 2 x 30 days = 120 units.
    expect(row!.monthlyKwh).toBeCloseTo(120, 5);
    expect(b.estimatedMonthlyKwh).toBeCloseTo(120, 5);
  });

  it('can become a saving suggestion', () => {
    const m = withCustom([], specs, [{ ...sewing, watts: 1200, hoursPerDay: 8 }]);
    const b = buildBreakdown(m.inventory, m.specs, 900, { billMonth: 7 });
    const tariff = loadTariff(tariffJson as never, {
      protectedSlabModel: 'telescopic',
      unprotectedSlabModel: 'repricing',
      lifelineSlabModel: 'repricing',
      fixedChargeBasis: 'perKw',
    });
    const actions = rankedActions(b, upgrades, m.specs, {
      monthlyUnits: 900, status: 'unprotected', sanctionedLoadKw: 3, tariff,
    });
    // It is the biggest thing in the house, so the free "run it less" action
    // must be about it. A custom appliance has no upgrade path and never will.
    expect(actions.some((a) => /sewing machine/i.test(a.label))).toBe(true);
  });

  it('is counted in any month, because we have no season for it', () => {
    const m = withCustom([], specs, [sewing]);
    const july = buildBreakdown(m.inventory, m.specs, 500, { billMonth: 7 });
    const jan = buildBreakdown(m.inventory, m.specs, 500, { billMonth: 1 });
    expect(july.items[0]!.monthlyKwh).toBeCloseTo(jan.items[0]!.monthlyKwh, 5);
  });

  it('never displaces or collides with a catalogue appliance', () => {
    const m = withCustom([{ id: 'fridge', count: 1 }], specs, [sewing]);
    expect(m.inventory.map((i) => i.id)).toContain('fridge');
    expect(m.inventory.filter((i) => isCustomId(i.id))).toHaveLength(1);
    expect(new Set(m.specs.map((s) => s.id)).size).toBe(m.specs.length);
  });

  it('throws nothing away and adds nothing when there are none', () => {
    const m = withCustom([{ id: 'fridge', count: 1 }], specs, []);
    expect(m.inventory).toHaveLength(1);
    expect(m.specs).toHaveLength(specs.length);
  });

  it('drops entries a person could not have meant', () => {
    const cleaned = sanitiseCustom([
      { name: '', watts: 100, count: 1, hoursPerDay: 1, when: 'day' },
      { name: 'Ghost', watts: 0, count: 1, hoursPerDay: 1, when: 'day' },
      { name: 'Reactor', watts: 99_000, count: 1, hoursPerDay: 1, when: 'day' },
      { name: 'Clock', watts: 5, count: 1, hoursPerDay: 25, when: 'day' },
      { name: 'Fine', watts: 250, count: 1, hoursPerDay: 3, when: 'night' },
    ] as never);
    expect(cleaned.map((c) => c.name)).toEqual(['Fine']);
  });

  it('keeps the specs and the counts in step', () => {
    // A count pointing at an id with no spec is silently dropped by
    // buildBreakdown, which is the exact failure this module exists to avoid.
    const { specs: s, counts } = expandCustom([sewing, { ...sewing, name: 'Welder' }]);
    expect(counts.map((c) => c.id).sort()).toEqual(s.map((x) => x.id).sort());
  });
});
