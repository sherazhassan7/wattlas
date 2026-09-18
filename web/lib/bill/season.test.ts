import { describe, expect, it } from 'vitest';
import appliancesJson from '@/data/appliance-wattages.json';
import { buildBreakdown, seasonFactor } from './appliances';
import type { ApplianceSpec } from './appliances';

const specs = appliancesJson.appliances as unknown as ApplianceSpec[];

/**
 * Reported: "if the bill month is summer, geysers and heaters aren't counted".
 *
 * `season` was doing two jobs. It is what an appliance is usually used in,
 * which is a fine thing to know and still sets the default hours. It was also
 * deciding whether the thing counted at all, which is right for a ceiling fan
 * and wrong for everything that heats: people run geysers in July, and a
 * household that added one watched the form take it and then ignore it.
 */
describe('a heating appliance counts in whatever month it is added', () => {
  const JULY = 7;
  const JANUARY = 1;

  it.each(['geyser_electric', 'room_heater'])('%s counts in July', (id) => {
    const b = buildBreakdown([{ id, count: 1, hoursPerDay: 3 }], specs, 500, { billMonth: JULY });
    const row = b.items.find((i) => i.id === id);
    expect(row, `${id} is missing from the breakdown`).toBeDefined();
    expect(row!.seasonFactor).toBe(1);
    expect(row!.monthlyKwh).toBeGreaterThan(0);
  });

  it('an air conditioner used for heating counts in July too', () => {
    const b = buildBreakdown(
      [{ id: 'ac_1_5ton_heat', count: 1, hoursPerDay: 4 }], specs, 500, { billMonth: JULY },
    );
    expect(b.items.find((i) => i.id === 'ac_1_5ton_heat')!.monthlyKwh).toBeGreaterThan(0);
  });

  it('counts the same in January, so the month changes nothing for them', () => {
    const july = buildBreakdown([{ id: 'geyser_electric', count: 1, hoursPerDay: 3 }], specs, 500, { billMonth: JULY });
    const jan = buildBreakdown([{ id: 'geyser_electric', count: 1, hoursPerDay: 3 }], specs, 500, { billMonth: JANUARY });
    expect(july.items[0]!.monthlyKwh).toBeCloseTo(jan.items[0]!.monthlyKwh, 5);
  });

  it('counts cooling in winter too, which is the same rule the other way up', () => {
    /* The first pass fixed heating only, and the asymmetry was the complaint:
       hot water in the north in July is ordinary, and so is an air conditioner
       in Karachi in January. Nothing the household lists is scaled by season
       now, in either direction. */
    for (const id of ['ac_1_5ton', 'fan_ceiling_ac', 'cooler_air']) {
      const jan = buildBreakdown([{ id, count: 1, hoursPerDay: 5 }], specs, 500, { billMonth: JANUARY });
      const jul = buildBreakdown([{ id, count: 1, hoursPerDay: 5 }], specs, 500, { billMonth: JULY });
      expect(jan.items[0]!.monthlyKwh, `${id} in January`).toBeGreaterThan(0);
      expect(jan.items[0]!.monthlyKwh, id).toBeCloseTo(jul.items[0]!.monthlyKwh, 6);
    }
  });

  it('gives every listed appliance a factor of one, whatever the month', () => {
    // The single statement of the rule. If this ever fails, an appliance
    // somebody typed in has been quietly discounted for the time of year.
    const every = specs.map((sp) => ({ id: sp.id, count: 1, hoursPerDay: 2 }));
    for (const billMonth of [1, 4, 7, 10]) {
      const b = buildBreakdown(every, specs, 2000, { billMonth });
      for (const item of b.items) {
        expect(item.seasonFactor, `${item.id} in month ${billMonth}`).toBe(1);
        expect(item.monthlyKwh, `${item.id} in month ${billMonth}`).toBeGreaterThan(0);
      }
    }
  });

  it('keeps seasonFactor itself honest, for whatever still asks it', () => {
    // The function still answers "how much of this thing's year is in this
    // month", which is a true and useful thing. It just no longer decides
    // whether an appliance the household listed exists.
    expect(seasonFactor('summer', JANUARY)).toBeLessThan(0.5);
    expect(seasonFactor('summer', JULY)).toBeGreaterThan(0.5);
  });

  it('leaves no appliance that a month can zero', () => {
    /* This used to check a per-appliance flag. The flag is gone: the rule is
       not "these particular things are exempt" but "nothing the household
       listed is scaled by the calendar", which is a property of the breakdown
       rather than of the data, and is asserted above across every spec and
       four months. What is worth guarding here is that the data cannot bring
       the old behaviour back by itself. */
    const scaled = specs.filter((sp) => (sp as { countAlways?: boolean }).countAlways !== undefined);
    expect(scaled.map((sp) => sp.id)).toEqual([]);
  });
});
