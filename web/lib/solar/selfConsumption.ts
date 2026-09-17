import {
  SolarInputError,
  type CityResource,
  type DaytimeOccupancy,
  type Hourly,
  type LoadShapes,
  type Monthly,
  type MonthlyFlow,
} from './types';

export const DAYS_IN_MONTH: Monthly = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/**
 * Hour-by-hour overlap of load and generation for one month.
 *
 * self-consumed = sum over hours of min(load_h, generation_h)
 *
 * The min() is why this cannot be a stored constant. It depends on the ABSOLUTE
 * magnitude of both series, so it changes with system size and with household
 * consumption. For a 400-unit household on the summer at-home profile the
 * self-consumption ratio runs about 0.72 at 2 kWp, 0.53 at 3 kWp, 0.34 at
 * 5 kWp and 0.18 at 10 kWp. Any single stored number is wrong at every size
 * but one.
 *
 * The overlap is computed on an average day and multiplied by days in the
 * month. That is an approximation: it ignores day-to-day variance in both
 * cloud cover and household behaviour, and because min() is concave, averaging
 * first slightly OVERSTATES self-consumption relative to a true daily
 * simulation. The bias is small at domestic scale and in the same direction as
 * the other resource-side approximations, so it is stated rather than
 * corrected. Correcting it needs daily generation data the free products do
 * not provide.
 */
export function blendProfile(
  shapes: LoadShapes,
  occupancy: DaytimeOccupancy,
  summerWeight: number,
  /**
   * How much of the day somebody is actually there, 0 to 1.
   *
   * "Is anyone home during the day" is not a yes-or-no question. A house with a
   * baby in it, a house where one person works shifts, and a house locked from
   * eight to six are three different load curves, and the form offered two
   * buttons. The answer is a dial, so this is one.
   *
   * There are exactly TWO measured profiles, and no more are invented here.
   * A presence of 0.6 is six parts of the at-home curve to four of the empty
   * one - the same arithmetic this function already does between summer and
   * winter, applied on the other axis. That is an interpolation between two
   * measurements, which is honest; a third hand-drawn curve would not be.
   *
   * Omitted, it falls back to the binary `occupancy`, so every existing caller
   * and every stored context behaves exactly as before.
   */
  presence?: number,
): Hourly {
  if (summerWeight < 0 || summerWeight > 1) {
    throw new SolarInputError('summerWeight', `must be in [0, 1], received ${summerWeight}`);
  }
  if (presence !== undefined && (presence < 0 || presence > 1)) {
    throw new SolarInputError('presence', `must be in [0, 1], received ${presence}`);
  }

  const bySeason = (o: DaytimeOccupancy): Hourly => {
    const summer = shapes.profiles[`summer_${o}` as const].hourlyShare;
    const winter = shapes.profiles[`winter_${o}` as const].hourlyShare;
    if (summerWeight === 1) return summer;
    if (summerWeight === 0) return winter;
    return summer.map((v, h) => v * summerWeight + winter[h] * (1 - summerWeight));
  };

  if (presence === undefined) return bySeason(occupancy);
  if (presence === 1) return bySeason('someone_home');
  if (presence === 0) return bySeason('empty_daytime');

  const home = bySeason('someone_home');
  const away = bySeason('empty_daytime');
  return home.map((v, h) => v * presence + away[h] * (1 - presence));
}

export interface MonthInput {
  readonly monthIndex: number;
  readonly monthlyUnits: number;
  readonly kwp: number;
  readonly resource: CityResource;
  readonly shapes: LoadShapes;
  readonly occupancy: DaytimeOccupancy;
  /** 0-1. See `blendProfile`. Omitted, `occupancy` decides on its own. */
  readonly daytimePresence?: number;
  readonly summerWeight: number;
}

export function computeMonthlyFlow(input: MonthInput): MonthlyFlow {
  const { monthIndex, monthlyUnits, kwp, resource, shapes, occupancy, summerWeight } = input;
  const presence = input.daytimePresence;

  if (monthIndex < 0 || monthIndex > 11) {
    throw new SolarInputError('monthIndex', `must be 0-11, received ${monthIndex}`);
  }
  if (monthlyUnits < 0) {
    throw new SolarInputError('monthlyUnits', `must be non-negative, received ${monthlyUnits}`);
  }

  const days = DAYS_IN_MONTH[monthIndex];
  const loadShape = blendProfile(shapes, occupancy, summerWeight, presence);
  const genShape = shapes.generationShapeNormalised;

  const generationKwh = resource.monthlyRooftopKwhPerKwp[monthIndex] * kwp;
  const dailyLoad = monthlyUnits / days;
  const dailyGen = generationKwh / days;

  let selfConsumedDaily = 0;
  for (let h = 0; h < 24; h++) {
    selfConsumedDaily += Math.min(dailyLoad * loadShape[h], dailyGen * genShape[h]);
  }

  const selfConsumedKwh = selfConsumedDaily * days;
  const exportedKwh = Math.max(0, generationKwh - selfConsumedKwh);

  return {
    monthIndex,
    generationKwh,
    selfConsumedKwh,
    exportedKwh,
    selfConsumptionRatio: generationKwh > 0 ? selfConsumedKwh / generationKwh : 0,
    selfSufficiencyRatio: monthlyUnits > 0 ? selfConsumedKwh / monthlyUnits : 0,
    // Under NET BILLING the slab is set by net import alone. Exported units are
    // a separate cash credit and do NOT cancel imported units the way they did
    // under net metering. Subtracting export here would be the single most
    // expensive mistake available in this file.
    netImportUnits: Math.max(0, monthlyUnits - selfConsumedKwh),
  };
}

export function computeYear(input: Omit<MonthInput, 'monthIndex' | 'summerWeight'> & {
  summerWeight: Monthly;
}): MonthlyFlow[] {
  return Array.from({ length: 12 }, (_, m) =>
    computeMonthlyFlow({ ...input, monthIndex: m, summerWeight: input.summerWeight[m] }),
  );
}
