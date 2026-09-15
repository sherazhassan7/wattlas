import { describe, expect, it } from 'vitest';

import resourceJson from '@/data/solar-resource.json';
import shapesJson from '@/data/household-load-shape.json';
import appliancesJson from '@/data/appliance-wattages.json';

import { existingSolarOffset, trueConsumptionFromMeter } from './existingOffset';
import { toCityResource, toLoadShapes } from './loadSolarData';
import { buildBreakdown } from '@/lib/bill/appliances';
import type { ApplianceSpec } from '@/lib/bill/appliances';

const resource = toCityResource(resourceJson, 'Lahore');
const shapes = toLoadShapes(shapesJson);
const specs = appliancesJson.appliances as unknown as ApplianceSpec[];

const offset = (totalConsumptionKwh: number, kwp: number, billMonth = 6) =>
  existingSolarOffset({
    totalConsumptionKwh,
    kwp,
    occupancy: 'someone_home',
    billMonth,
    resource,
    shapes,
  });

describe('what a household own panels take off their meter', () => {
  it('is zero without a system, and leaves consumption alone', () => {
    const o = offset(1200, 0);
    expect(o.selfConsumedKwh).toBe(0);
    expect(o.expectedGridUnits).toBe(1200);
  });

  it('grows with system size but never past what the house uses', () => {
    const small = offset(1200, 2);
    const big = offset(1200, 10);
    expect(big.selfConsumedKwh).toBeGreaterThan(small.selfConsumedKwh);
    expect(big.selfConsumedKwh).toBeLessThanOrEqual(1200);
    // And never past what the roof made.
    expect(big.selfConsumedKwh).toBeLessThanOrEqual(big.generationKwh);
  });

  it('covers less of an empty house than of an occupied one', () => {
    // Self-consumption is an OVERLAP. A house with nobody in it during the day
    // is using its power in the evening, when the roof makes nothing.
    const home = offset(1200, 5);
    const empty = existingSolarOffset({
      totalConsumptionKwh: 1200,
      kwp: 5,
      occupancy: 'empty_daytime',
      billMonth: 6,
      resource,
      shapes,
    });
    expect(empty.selfConsumedKwh).toBeLessThan(home.selfConsumedKwh);
  });

  it('never subtracts exported units from the bill', () => {
    /* Under net billing an exported unit is a cash credit, not a unit back off
       the meter. A tiny household with a big roof exports most of what it makes
       and its grid units still cannot go below zero, nor be reduced by export. */
    const o = offset(100, 10);
    expect(o.exportedKwh).toBeGreaterThan(0);
    expect(o.expectedGridUnits).toBe(Math.max(0, 100 - o.selfConsumedKwh));
    expect(o.expectedGridUnits).toBeGreaterThanOrEqual(0);
  });
});

describe('the appliance breakdown measures against use, not against the bill', () => {
  /* The reported bug, as a test. A 5 kW system, a bill of 600 units, and an
     appliance list worth about 1,200. Before this the breakdown compared 1,200
     against 600, reported the list as twice too big, and told the household to
     distrust their own answers - when the gap was their solar. */
  const inventory = [
    { id: 'ac_1_5ton', count: 2, hoursPerDay: 8 },
    { id: 'fan_ceiling_old', count: 6, hoursPerDay: 14 },
    { id: 'fridge', count: 1 },
  ];
  const dry = buildBreakdown(inventory, specs, 600, { billMonth: 6 });
  const solar = offset(dry.estimatedMonthlyKwh, 5);
  const wet = buildBreakdown(inventory, specs, 600, {
    billMonth: 6,
    solarSelfConsumedKwh: solar.selfConsumedKwh,
  });

  it('reads as wildly over without the offset', () => {
    expect(dry.estimatedMonthlyKwh).toBeGreaterThan(900);
    expect(dry.coveragePercent!).toBeGreaterThan(150);
    expect(dry.caveats.join(' ')).toMatch(/something is missing/i);
  });

  it('reads as plausible once the panels are counted', () => {
    expect(wet.unitsUsedIncludingSolar!).toBeGreaterThan(600);
    expect(wet.coveragePercent!).toBeLessThan(dry.coveragePercent!);
    expect(wet.solarSelfConsumedKwh).toBeGreaterThan(0);
  });

  it('explains the gap rather than calling it an error', () => {
    expect(wet.caveats.join(' ')).toMatch(/your panels supplied about/i);
    expect(wet.caveats.join(' ')).toMatch(/adds up to more than your bill/i);
  });

  it('changes nothing at all for a household with no solar', () => {
    const none = buildBreakdown(inventory, specs, 600, {
      billMonth: 6,
      solarSelfConsumedKwh: 0,
    });
    expect(none.coveragePercent).toBe(dry.coveragePercent);
    expect(none.unitsUnaccountedFor).toBe(dry.unitsUnaccountedFor);
    expect(none.solarSelfConsumedKwh).toBe(0);
    expect(none.caveats.join(' ')).not.toMatch(/your panels/i);
  });
});

describe('the offset is solved from the meter, not from the appliance list', () => {
  /* The first version derived self-consumption from the appliance total, which
     is only right when the list is complete. A real household entered fourteen
     appliances adding to 411 units against a 451-unit bill, and the offset came
     out at 210 instead of 369 - computed against a load curve two thirds the
     size of the real one. It also made the size of someone's solar array depend
     on how much of the form they had filled in. */
  const solve = (metered: number, kwp: number, billMonth = 7) =>
    trueConsumptionFromMeter({
      meteredUnits: metered,
      kwp,
      occupancy: 'someone_home',
      billMonth,
      resource,
      shapes,
    });

  it('satisfies its own fixed point: total = metered + self-consumed', () => {
    const s = solve(451, 5);
    expect(s.totalConsumptionKwh).toBeCloseTo(451 + s.selfConsumedKwh, 0);
  });

  it('does not depend on the appliance list at all', () => {
    // Same meter, same roof, same month: one answer, whatever the form holds.
    expect(solve(451, 5).selfConsumedKwh).toBe(solve(451, 5).selfConsumedKwh);
  });

  it('leaves the metered figure exactly as recorded', () => {
    // The meter is measured. Nothing here may move it.
    expect(solve(451, 5).expectedGridUnits).toBe(451);
  });

  it('is zero without a system', () => {
    const s = solve(451, 0);
    expect(s.selfConsumedKwh).toBe(0);
    expect(s.totalConsumptionKwh).toBe(451);
  });

  it('terminates on a roof far larger than the house', () => {
    // Monotone and bounded by generation, so the loop cannot run away.
    const s = solve(50, 20);
    expect(Number.isFinite(s.totalConsumptionKwh)).toBe(true);
    expect(s.selfConsumedKwh).toBeLessThanOrEqual(s.generationKwh);
  });
});
