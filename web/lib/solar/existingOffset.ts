import { computeMonthlyFlow } from './selfConsumption';
import { DEFAULT_SUMMER_WEIGHT } from './types';
import type { CityResource, DaytimeOccupancy, LoadShapes, Monthly } from './types';

/**
 * What a household's existing panels take off the meter.
 *
 * THE BUG THIS EXISTS TO FIX.
 *
 * Every comparison in this product was between the appliance list and the units
 * printed on the bill, and for a household with solar those are not the same
 * quantity. The bill records NET IMPORT - what the grid had to supply after the
 * roof had supplied what it could. A house using 1,200 units a month with a
 * 5 kW system might be billed for 600 of them, and the appliance breakdown would
 * report that the list "adds up to 1,200 units but your bill says 600", tell the
 * reader to distrust their own answers, and rank actions against a bill that was
 * already half solar.
 *
 * Nothing was wrong with the appliance list in that case. The comparison was
 * wrong. So the figure the inventory should be measured against is
 *
 *     what the meter recorded  +  what the panels supplied to the house
 *
 * and this computes the second term.
 *
 * WHY IT IS NOT A FIXED PERCENTAGE. Self-consumption is the hour-by-hour
 * overlap of load and generation, sum over hours of min(load, generation). It
 * depends on the absolute size of both, so the same roof covers a much larger
 * share of a small household's use than of a large one's, and a house that is
 * empty all day self-consumes far less than one that is not. `computeMonthlyFlow`
 * already does this properly for the solar advice; this is the same calculation
 * pointed at a system the household already owns.
 *
 * WHAT IT DOES NOT DO. Exported units are not subtracted from anything. Under
 * net billing an exported unit is a cash credit, not a unit back off the bill,
 * and treating it as one would be the most expensive mistake available here.
 * Only the self-consumed part ever offsets consumption.
 */
export interface ExistingOffsetInput {
  /** Total household consumption, panels included. Usually the appliance total. */
  readonly totalConsumptionKwh: number;
  readonly kwp: number;
  readonly occupancy: DaytimeOccupancy;
  /** 0-1. How much of the daytime somebody is there. See `blendProfile`. */
  readonly daytimePresence?: number;
  /** 1-12, as printed on the bill. */
  readonly billMonth: number;
  readonly resource: CityResource;
  readonly shapes: LoadShapes;
  readonly summerWeight?: Monthly;
}

export interface ExistingOffset {
  /** What the roof produced this month. */
  readonly generationKwh: number;
  /** The part of it the house used as it was produced. This is the offset. */
  readonly selfConsumedKwh: number;
  /** The rest, which earns a credit and does not reduce units. */
  readonly exportedKwh: number;
  /** What the meter should record if the inventory is right. */
  readonly expectedGridUnits: number;
  readonly provenance: 'estimated';
}

export function existingSolarOffset(input: ExistingOffsetInput): ExistingOffset {
  const { totalConsumptionKwh, kwp, occupancy, billMonth, resource, shapes } = input;
  const weight = input.summerWeight ?? DEFAULT_SUMMER_WEIGHT;

  if (!(kwp > 0) || !(totalConsumptionKwh > 0)) {
    return {
      generationKwh: 0,
      selfConsumedKwh: 0,
      exportedKwh: 0,
      expectedGridUnits: Math.max(0, totalConsumptionKwh),
      provenance: 'estimated',
    };
  }

  const monthIndex = billMonth - 1;
  const flow = computeMonthlyFlow({
    monthIndex,
    // The total the house USES, not the total it is billed for. Passing the
    // billed figure here is the original bug in miniature: it would compute the
    // overlap against a load curve that has already had the solar taken out of
    // it, and report a much smaller offset than the roof actually provides.
    monthlyUnits: totalConsumptionKwh,
    kwp,
    resource,
    shapes,
    occupancy,
    ...(input.daytimePresence !== undefined ? { daytimePresence: input.daytimePresence } : {}),
    summerWeight: weight[monthIndex] ?? 0,
  });

  return {
    generationKwh: flow.generationKwh,
    selfConsumedKwh: flow.selfConsumedKwh,
    exportedKwh: flow.exportedKwh,
    expectedGridUnits: flow.netImportUnits,
    provenance: 'estimated',
  };
}

/**
 * What a household really uses, given only what their meter recorded.
 *
 * WHY THIS IS NOT JUST `existingSolarOffset`. Self-consumption depends on TOTAL
 * consumption - it is the overlap of the whole load curve with generation - but
 * the only figure a household reliably has is the METERED one, which is total
 * minus that same self-consumption. The quantity appears on both sides:
 *
 *     total = metered + selfConsumed(total)
 *
 * The first version of this passed the appliance list total in as the estimate
 * of `total`, which works only when the appliance list is complete. It usually
 * is not - a real household entered fourteen appliances adding to 411 units
 * against a 451-unit bill - and the offset then came out too small, because it
 * was computed against a load curve two thirds the size of the real one. Worse,
 * it made the solar figure depend on how much of the form somebody filled in,
 * which is not a property of their roof.
 *
 * So it is solved instead. `selfConsumed` is monotonic in total and bounded
 * above by generation, so iterating from the metered figure converges upward
 * and quickly - a handful of passes, and the bound guarantees it terminates.
 * The result depends only on their meter, their roof, their city and whether
 * anybody is home, which are the things it should depend on.
 */
export function trueConsumptionFromMeter(
  input: Omit<ExistingOffsetInput, 'totalConsumptionKwh'> & { meteredUnits: number },
): ExistingOffset & { totalConsumptionKwh: number } {
  const { meteredUnits, kwp } = input;
  if (!(kwp > 0) || !(meteredUnits > 0)) {
    return {
      ...existingSolarOffset({ ...input, totalConsumptionKwh: Math.max(0, meteredUnits) }),
      totalConsumptionKwh: Math.max(0, meteredUnits),
    };
  }

  let total = meteredUnits;
  let offset = existingSolarOffset({ ...input, totalConsumptionKwh: total });
  for (let i = 0; i < 12; i++) {
    const next = meteredUnits + offset.selfConsumedKwh;
    if (Math.abs(next - total) < 0.5) break;
    total = next;
    offset = existingSolarOffset({ ...input, totalConsumptionKwh: total });
  }

  return { ...offset, totalConsumptionKwh: total, expectedGridUnits: meteredUnits };
}
