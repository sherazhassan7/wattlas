import { savingFromReducingUnits } from '../bill/rateEngine';
import { paybackYears } from './cashflow';
import { blendProfile, computeYear, DAYS_IN_MONTH } from './selfConsumption';
import {
  DEFAULT_SUMMER_WEIGHT,
  type AdvisorInputs,
  type BatteryAssessment,
  type BatteryMonth,
  type Household,
  type SolarPath,
} from './types';

/**
 * Batteries, priced.
 *
 * THE MISCONCEPTION THIS MODULE EXISTS TO CORRECT: most buyers believe a
 * battery cuts the bill by moving usage to cheaper hours. Without a
 * time-of-use meter that saves exactly nothing, because every unit costs the
 * same whatever hour it is used. The tool has to say so plainly rather than let
 * the number imply agreement.
 *
 * The real case is different and better. Under net billing a surplus unit is
 * sold back at about Rs 11 while a unit used at home is worth the household's
 * retail rate, Rs 22 to 47. A battery converts the first into the second. That
 * spread did not exist under net metering, when export was credited at Rs 25.9,
 * close to retail. So batteries genuinely became more attractive on 9 February
 * 2026, just not for the reason most buyers give.
 *
 * On the independent path the spread is the whole retail rate, because the
 * alternative to storing a surplus unit is throwing it away.
 */

/** Sizes offered in the joint sweep. Domestic lithium is sold in ~5 kWh racks. */
export const BATTERY_STEPS_KWH: readonly number[] = [0, 5, 10, 15];

interface DailyLimits {
  /** Surplus available to charge with, on an average day of the month. */
  readonly chargeableKwh: number;
  /** Load after dark available to discharge into, same day. */
  readonly dischargeableKwh: number;
}

/**
 * What an average day in one month offers a battery, hour by hour.
 *
 * Both limits matter and they bind in different households. A house that is
 * empty all day has plenty of surplus and plenty of evening load, so a battery
 * cycles fully. A house that runs its air conditioning through the afternoon
 * and goes quiet at night has neither: little surplus to store, and nothing to
 * discharge into once it is stored.
 */
export function dailyLimits(
  monthIndex: number,
  monthlyUnits: number,
  generationKwh: number,
  inputs: AdvisorInputs,
  household: Household,
): DailyLimits {
  const summerWeight = inputs.summerWeight ?? DEFAULT_SUMMER_WEIGHT;
  const days = DAYS_IN_MONTH[monthIndex];
  const loadShape = blendProfile(
    inputs.shapes,
    household.occupancy,
    summerWeight[monthIndex],
    household.daytimePresence,
  );
  const genShape = inputs.shapes.generationShapeNormalised;

  const dailyLoad = monthlyUnits / days;
  const dailyGen = generationKwh / days;

  let chargeableKwh = 0;
  let dischargeableKwh = 0;
  for (let h = 0; h < 24; h++) {
    const gen = dailyGen * genShape[h];
    const load = dailyLoad * loadShape[h];
    // Daylight is defined by the generation curve itself rather than by clock
    // hours, so it moves with the season along with everything else.
    if (genShape[h] > 0) chargeableKwh += Math.max(0, gen - load);
    else dischargeableKwh += load;
  }
  return { chargeableKwh, dischargeableKwh };
}

export interface BatteryInput {
  readonly household: Household;
  readonly inputs: AdvisorInputs;
  readonly kwp: number;
  readonly capacityKwh: number;
  readonly path: SolarPath;
}

export function assessBattery(input: BatteryInput): BatteryAssessment | null {
  const { household, inputs, kwp, capacityKwh, path } = input;
  if (capacityKwh <= 0) return null;

  const { costs, tariff } = inputs;
  const spec = costs.battery;
  const usableCapacityKwh = capacityKwh * spec.depthOfDischarge;
  const summerWeight = inputs.summerWeight ?? DEFAULT_SUMMER_WEIGHT;

  const flows = computeYear({
    monthlyUnits: household.monthlyUnits,
    kwp,
    resource: inputs.resource,
    shapes: inputs.shapes,
    occupancy: household.occupancy,
    ...(household.daytimePresence !== undefined
      ? { daytimePresence: household.daytimePresence }
      : {}),
    summerWeight,
  });

  const monthly: BatteryMonth[] = [];
  let annualCycledKwh = 0;
  let annualValuePkr = 0;
  let boundBySurplus = 0;
  let boundByEveningLoad = 0;
  let boundByCapacity = 0;

  for (const f of flows) {
    const days = DAYS_IN_MONTH[f.monthIndex];
    const limits = dailyLimits(
      f.monthIndex,
      household.monthlyUnits,
      f.generationKwh,
      inputs,
      household,
    );
    const dailyCycled = Math.min(
      limits.chargeableKwh,
      limits.dischargeableKwh,
      usableCapacityKwh,
    );
    const cycledKwh = dailyCycled * days;

    if (dailyCycled === limits.chargeableKwh) boundBySurplus++;
    else if (dailyCycled === limits.dischargeableKwh) boundByEveningLoad++;
    else boundByCapacity++;

    /**
     * The household's own marginal rate, obtained by DIFFERENCING two bills at
     * this month's net import rather than by reading a band rate off the slab
     * table. Same rule as everywhere else in this codebase: under the repricing
     * interpretation a band rate misprices a boundary-crossing unit by up to
     * roughly 29x, and it never sees the fixed-charge step or the recovery of
     * protected status.
     */
    const delivered = cycledKwh * spec.roundTripEfficiency;
    const n = Math.max(1, Math.round(delivered));
    const netImport = Math.max(0, Math.round(f.netImportUnits));

    /**
     * THE STRONGEST BATTERY CASE IN THE WHOLE PRODUCT.
     *
     * A time-of-use household charges from daytime surplus, which is off-peak
     * and worth Rs 34.53, and discharges into the evening, which is PEAK and
     * worth Rs 46.85. So the displaced unit is a peak unit, not a blended one
     * and not an off-peak one: the whole point of the battery is that it moves
     * energy from the cheap window to the dear one.
     *
     * Against an Rs 11 export credit that is a Rs 35.85 spread, wider than
     * anything else in the model.
     */
    const marginalRate =
      household.meterType === 'tou'
        ? tariff.timeOfUse.peakRatePerUnit
        : savingFromReducingUnits(
            {
              units: netImport,
              status: household.status,
              sanctionedLoadKw: household.sanctionedLoadKw,
              tariff,
            },
            n,
          ) / n;

    /**
     * Value per kWh cycled.
     *
     * grid_tied   : retail x round-trip efficiency - export. Note the asymmetry,
     *               which is the whole point. Putting one unit into the battery
     *               forfeits the FULL export credit on that unit, but only
     *               `roundTripEfficiency` of a unit comes back out to displace a
     *               retail one. Applying the efficiency to both terms would
     *               flatter the battery by refunding part of a credit that is
     *               lost in full.
     * independent : retail x round-trip efficiency. The alternative to storing
     *               is throwing the unit away, so the whole retail rate is new
     *               and there is no credit to forfeit.
     */
    const perKwh =
      path === 'grid_tied'
        ? marginalRate * spec.roundTripEfficiency - costs.exportCreditPkrPerUnit
        : marginalRate * spec.roundTripEfficiency;
    const valuePkr = Math.max(0, perKwh) * cycledKwh;

    annualCycledKwh += cycledKwh;
    annualValuePkr += valuePkr;
    monthly.push({
      monthIndex: f.monthIndex,
      chargeableKwh: limits.chargeableKwh * days,
      dischargeableKwh: limits.dischargeableKwh * days,
      cycledKwh,
      marginalRatePkrPerUnit: marginalRate,
      valuePkr,
    });
  }

  const cyclesPerYear = usableCapacityKwh > 0 ? annualCycledKwh / usableCapacityKwh : 0;
  // Life is whichever runs out first, the calendar or the cycle count.
  const yearsFromCycles: [number, number] = [
    cyclesPerYear > 0 ? spec.cycles[0] / cyclesPerYear : Infinity,
    cyclesPerYear > 0 ? spec.cycles[1] / cyclesPerYear : Infinity,
  ];
  const lifeYears: [number, number] = [
    Math.min(spec.expectedYears[0], yearsFromCycles[0]),
    Math.min(spec.expectedYears[1], yearsFromCycles[1]),
  ];
  const limitedBy = lifeYears[0] === yearsFromCycles[0] ? 'cycles' : 'calendar';

  const upfrontCostPkr: [number, number] = [
    Math.round(capacityKwh * spec.perKwhPkr[0]),
    Math.round(capacityKwh * spec.perKwhPkr[1]),
  ];

  // Best case is the cheap battery lasting long; worst is the dear one dying
  // early. A battery has no cleaning cost and no inverter of its own here: a
  // hybrid inverter is already in the system price.
  const payback: [number | null, number | null] = [
    paybackYears({
      upfrontPkr: upfrontCostPkr[0],
      year1BenefitPkr: annualValuePkr,
      cleaningPerYearPkr: 0,
      inverterReplacementYear: 0,
      inverterCostPkr: 0,
      degradationPerYear: 0,
      horizonYears: Math.floor(lifeYears[1]),
    }),
    paybackYears({
      upfrontPkr: upfrontCostPkr[1],
      year1BenefitPkr: annualValuePkr,
      cleaningPerYearPkr: 0,
      inverterReplacementYear: 0,
      inverterCostPkr: 0,
      degradationPerYear: 0,
      horizonYears: Math.floor(lifeYears[0]),
    }),
  ];

  const bindingLimit: BatteryAssessment['bindingLimit'] =
    boundByEveningLoad >= boundBySurplus && boundByEveningLoad >= boundByCapacity
      ? 'evening_load'
      : boundBySurplus >= boundByCapacity
        ? 'surplus'
        : 'capacity';

  const reasonsToBuy = [
    path === 'grid_tied'
      ? 'It keeps power your panels make in the middle of the day and gives it back to you in the ' +
        'evening. That turns a unit you would have sold back for about ' +
        `Rs ${costs.exportCreditPkrPerUnit} into a unit you do not have to buy.`
      : 'Without it, everything your panels make that the house is not using at that moment is ' +
        'thrown away. A battery keeps it for the evening, when you would otherwise be buying it.',
    'It keeps your lights and fans on during load shedding. That is worth something to most ' +
      'households, and this page does not try to put a rupee figure on it.',
  ];

  const reasonsToBuyUr = [
    path === 'grid_tied'
      ? 'یہ دوپہر میں آپ کے پینلوں کی بنائی ہوئی بجلی رکھ لیتی ہے اور شام کو واپس دے دیتی ہے۔ اس طرح ' +
        `جو یونٹ آپ تقریباً Rs ${costs.exportCreditPkrPerUnit} میں واپس بیچ دیتے، وہ ایسا یونٹ بن جاتا ہے ` +
        'جو آپ کو خریدنا ہی نہیں پڑتا۔'
      : 'اس کے بغیر، پینل جو بجلی بناتے ہیں اور اس وقت گھر استعمال نہیں کر رہا، وہ ساری ضائع ہو جاتی ہے۔ ' +
        'بیٹری اسے شام کے لیے رکھ لیتی ہے، جب آپ ویسے اسے خرید رہے ہوتے۔',
    'یہ لوڈ شیڈنگ میں آپ کی لائٹیں اور پنکھے چلتے رکھتی ہے۔ زیادہ تر گھروں کے لیے اس کی اپنی قیمت ہے، ' +
      'اور یہ صفحہ اس پر روپے کا ہندسہ لگانے کی کوشش نہیں کرتا۔',
  ];

  const misconceptions = [
    'A battery does not make your units cheaper. Unless your meter charges different rates at ' +
      'different times of day, and almost no domestic meter in Pakistan does, storing power to use ' +
      'later saves you nothing on its own. Anyone who tells you otherwise is selling you one.',
  ];

  const misconceptionsUr = [
    'بیٹری آپ کے units سستے نہیں کرتی۔ جب تک آپ کا میٹر دن کے مختلف اوقات پر مختلف ریٹ نہ لگائے — اور ' +
      'پاکستان میں گھریلو میٹروں میں سے شاید ہی کوئی ایسا کرتا ہو — بجلی بعد میں استعمال کرنے کے لیے ' +
      'محفوظ کرنے سے خود بخود کوئی بچت نہیں ہوتی۔ جو آپ کو اس کے برعکس بتا رہا ہے، وہ آپ کو بیٹری بیچ ' +
      'رہا ہے۔',
  ];

  const caveats = [
    `Battery prices are Rs ${spec.perKwhPkr[0].toLocaleString('en-US')} to ` +
      `Rs ${spec.perKwhPkr[1].toLocaleString('en-US')} per kWh, dated ${costs.priceDate}, from ` +
      'vendor listings rather than quotes.',
    `Worked at ${Math.round(spec.depthOfDischarge * 100)}% usable capacity and ` +
      `${Math.round(spec.roundTripEfficiency * 100)}% round-trip efficiency. About ` +
      `${Math.round(spec.roundTripEfficiency * 100)} units come back out for every 100 put in.`,
    bindingLimit === 'evening_load'
      ? 'Your evening and night use is what limits this, not the battery. A bigger one would sit ' +
        'part empty.'
      : bindingLimit === 'surplus'
        ? 'How much your panels have left over is what limits this. A bigger battery only helps if ' +
          'you also add panels.'
        : 'The battery itself is what limits this. There is more surplus and more evening use than ' +
          'it can hold.',
  ];

  const caveatsUr = [
    `بیٹری کی قیمتیں فی kWh Rs ${spec.perKwhPkr[0].toLocaleString('en-US')} سے ` +
      `Rs ${spec.perKwhPkr[1].toLocaleString('en-US')} ہیں، ${costs.priceDate} کی، جو دکانداروں کی ` +
      'فہرستوں سے لی گئی ہیں، باقاعدہ قیمت نامے سے نہیں۔',
    `حساب ${Math.round(spec.depthOfDischarge * 100)}% قابلِ استعمال گنجائش اور ` +
      `${Math.round(spec.roundTripEfficiency * 100)}% آنے جانے کی کارکردگی پر لگایا گیا ہے۔ ہر 100 units ` +
      `ڈالنے پر تقریباً ${Math.round(spec.roundTripEfficiency * 100)} units واپس نکلتے ہیں۔`,
    bindingLimit === 'evening_load'
      ? 'یہاں حد آپ کی شام اور رات کا استعمال لگا رہا ہے، بیٹری نہیں۔ اس سے بڑی بیٹری آدھی خالی پڑی رہے گی۔'
      : bindingLimit === 'surplus'
        ? 'یہاں حد یہ لگا رہی ہے کہ آپ کے پینلوں کے پاس کتنا بچتا ہے۔ بڑی بیٹری تبھی فائدہ دے گی جب آپ ' +
          'پینل بھی بڑھائیں۔'
        : 'یہاں حد خود بیٹری لگا رہی ہے۔ بچی ہوئی بجلی اور شام کا استعمال دونوں اس کی گنجائش سے زیادہ ہیں۔',
  ];

  return {
    capacityKwh,
    usableCapacityKwh,
    upfrontCostPkr,
    annualCycledKwh,
    annualValuePkr,
    valuePerKwhCycledPkr: annualCycledKwh > 0 ? annualValuePkr / annualCycledKwh : 0,
    cyclesPerYear,
    lifeYears,
    lifeLimitedBy: limitedBy,
    paybackYears: payback,
    // solar-costs.json is explicit that a battery rarely pays for itself on
    // bill savings alone and pays for itself in outage coverage. Where it does
    // not pay back, it is still offered, framed as buying reliability.
    paysBackOnSavings:
      payback[1] !== null && payback[1] <= (inputs.paybackBudgetYears ?? DEFAULT_BATTERY_BUDGET),
    bindingLimit,
    reasonsToBuy,
    reasonsToBuyUr,
    misconceptions,
    misconceptionsUr,
    monthly,
    provenance: 'estimated',
    caveats,
    caveatsUr,
  };
}

const DEFAULT_BATTERY_BUDGET = 7;
