import { cityLabel } from '../i18n/cities';
import { computeTariffCharges } from '../bill/rateEngine';
import type { SlabModel, Tariff } from '../bill/types';
import { assessBattery, BATTERY_STEPS_KWH } from './battery';
import { paybackYears } from './cashflow';
import { installedCost, findNonMonotonicAnchors, regulatoryCost } from './costCurve';
import { assessEligibility, extraUpfrontCost, isBlocked } from './eligibility';
import { computeYear, DAYS_IN_MONTH } from './selfConsumption';
import { buildComparison, grandfatheringLoss } from './verdict';
import {
  DEFAULT_SUMMER_WEIGHT,
  SolarInputError,
  type AdvisorInputs,
  type BothPathsAdvice,
  type ExpansionAssessment,
  type Household,
  type MonthlyFlow,
  type SizeAssessment,
  type SolarAdvice,
  type SolarPath,
  type StorageOption,
  type StorageSweep,
} from './types';

export { paybackYears } from './cashflow';

/**
 * Longest acceptable payback for an INCREMENT of capacity.
 *
 * `solar-costs.json` records that whole-system payback in Pakistan runs 3 to 5
 * years and that anything much shorter is a bug. Seven years leaves room for
 * the marginal kilowatt to be worth less than the first without being rejected
 * outright, while still stopping well before the point where a household is
 * buying panels to export at Rs 11.
 */
export const DEFAULT_PAYBACK_BUDGET_YEARS = 7;

/**
 * Value of the units solar keeps off the bill, computed by DIFFERENCING two
 * bills rather than multiplying by a marginal rate.
 *
 * Multiplying self-consumed units by the household's band rate is wrong in both
 * directions and the errors do not cancel. It misses the gain when solar pulls
 * a household back under the 200-unit protected threshold, which is worth
 * thousands of rupees in a single month. It also misses the fixed-charge step,
 * and under the repricing interpretation it misses the fact that dropping one
 * unit below a boundary reprices the entire month.
 */
function annualBillSaving(
  flows: readonly MonthlyFlow[],
  household: Household,
  tariff: Tariff,
): number {
  // A TIME-OF-USE HOUSEHOLD IS PRICED DIFFERENTLY, AND SOLAR IS WORTH LESS TO
  // THEM THAN THE SLAB ARITHMETIC IMPLIES.
  //
  // Every unit a rooftop system displaces is displaced in daylight, and
  // daylight is off-peak. So a self-consumed unit is worth the off-peak rate,
  // Rs 34.53 - not a slab marginal rate that can reach Rs 47.20, and not the
  // household's blended rate either, because the blend includes evening units
  // the panels were never going to displace.
  //
  // Using the blend here would overstate the case for solar by about ten per
  // cent for this household, which is exactly the direction a consumer tool
  // must not be wrong in.
  if (household.meterType === 'tou') {
    const offPeakRate = tariff.timeOfUse.offPeakRatePerUnit;
    return flows.reduce((sum, f) => sum + f.selfConsumedKwh * offPeakRate, 0);
  }

  let total = 0;
  for (const f of flows) {
    const base = {
      status: household.status,
      sanctionedLoadKw: household.sanctionedLoadKw,
      tariff,
    };
    const before = computeTariffCharges({ ...base, units: Math.round(household.monthlyUnits) });
    const after = computeTariffCharges({ ...base, units: Math.round(f.netImportUnits) });
    total += before.subtotalBeforeLeviesPkr - after.subtotalBeforeLeviesPkr;
  }
  return total;
}

interface YearEconomics {
  readonly flows: MonthlyFlow[];
  readonly annualGenerationKwh: number;
  readonly annualSelfConsumedKwh: number;
  readonly annualExportedKwh: number;
  readonly bestSaving: number;
  readonly modelUsed: SlabModel;
  readonly annualExportCreditPkr: number;
}

/** Everything about a year that does not depend on what the hardware costs. */
function yearEconomics(kwp: number, inputs: AdvisorInputs, household: Household): YearEconomics {
  const { tariff, resource, shapes, costs } = inputs;
  const summerWeight = inputs.summerWeight ?? DEFAULT_SUMMER_WEIGHT;
  const path: SolarPath = inputs.path ?? 'grid_tied';

  const flows = computeYear({
    monthlyUnits: household.monthlyUnits,
    kwp,
    resource,
    shapes,
    occupancy: household.occupancy,
    ...(household.daytimePresence !== undefined
      ? { daytimePresence: household.daytimePresence }
      : {}),
    summerWeight,
  });

  const annualGenerationKwh = flows.reduce((s, f) => s + f.generationKwh, 0);
  const annualSelfConsumedKwh = flows.reduce((s, f) => s + f.selfConsumedKwh, 0);
  const annualExportedKwh = flows.reduce((s, f) => s + f.exportedKwh, 0);

  // Price under both slab interpretations and take the lower saving until real
  // bills settle which one is correct. Understating is the safe direction.
  const models: SlabModel[] =
    inputs.slabModelPolicy === 'conservative' ? ['telescopic', 'repricing'] : [inputs.slabModelPolicy];

  let bestSaving = Infinity;
  let modelUsed: SlabModel = models[0];
  for (const m of models) {
    const t: Tariff = {
      ...tariff,
      byStatus: {
        lifeline: { ...tariff.byStatus.lifeline, slabModel: m },
        protected: tariff.byStatus.protected, // always telescopic, per the SoT
        unprotected: { ...tariff.byStatus.unprotected, slabModel: m },
      },
    };
    const saving = annualBillSaving(flows, household, t);
    if (saving < bestSaving) {
      bestSaving = saving;
      modelUsed = m;
    }
  }

  return {
    flows,
    annualGenerationKwh,
    annualSelfConsumedKwh,
    annualExportedKwh,
    bestSaving,
    modelUsed,
    // On the independent path there is no meter arrangement to export through,
    // so the surplus is curtailed and earns nothing. This is the whole reason
    // the two paths recommend different sizes: it is not a penalty applied on
    // top of the sweep, it is the sweep seeing that the extra kilowatt buys
    // nothing.
    annualExportCreditPkr:
      path === 'grid_tied' ? annualExportedKwh * costs.exportCreditPkrPerUnit : 0,
  };
}

/**
 * Annual net benefit at an arbitrary size, without pricing hardware.
 *
 * Used as the baseline for an expansion, where the size on the roof may not sit
 * on the sweep's 0.5 kWp grid.
 */
export function annualNetBenefitAt(
  kwp: number,
  inputs: AdvisorInputs,
  household: Household,
): number {
  if (kwp <= 0) return 0;
  const e = yearEconomics(kwp, inputs, household);
  const cleaning =
    (inputs.costs.operating.cleaningPerYearPkr[0] + inputs.costs.operating.cleaningPerYearPkr[1]) / 2;
  return e.bestSaving + e.annualExportCreditPkr - cleaning;
}

function assessSize(kwp: number, inputs: AdvisorInputs, household: Household): SizeAssessment {
  const { costs } = inputs;
  const path: SolarPath = inputs.path ?? 'grid_tied';

  const {
    flows,
    annualGenerationKwh,
    annualSelfConsumedKwh,
    annualExportedKwh,
    bestSaving,
    modelUsed,
    annualExportCreditPkr,
  } = yearEconomics(kwp, inputs, household);

  const cost = installedCost(kwp, costs);
  const regulatory = path === 'grid_tied' ? regulatoryCost(kwp, costs) : 0;
  const extra = extraUpfrontCost(
    assessEligibility(household, kwp, costs, { path, batteryKwh: inputs.batteryKwh }),
  );

  const upfrontLow = cost.installedPkr[0] + regulatory + extra[0];
  const upfrontHigh = cost.installedPkr[1] + regulatory + extra[1];

  const cleaningLow = costs.operating.cleaningPerYearPkr[0];
  const cleaningHigh = costs.operating.cleaningPerYearPkr[1];
  const grossBenefit = bestSaving + annualExportCreditPkr;

  // Inverter cost scales with system size; the table entries are for a nominal
  // 5 kW unit, so scale linearly and accept that as an approximation.
  const inverterScale = kwp / 5;
  const invLow = costs.operating.inverterCostPkr[0] * inverterScale;
  const invHigh = costs.operating.inverterCostPkr[1] * inverterScale;

  const best = paybackYears({
    upfrontPkr: upfrontLow,
    year1BenefitPkr: grossBenefit,
    cleaningPerYearPkr: cleaningLow,
    inverterReplacementYear: costs.operating.inverterReplacementYears[1],
    inverterCostPkr: invLow,
    degradationPerYear: costs.operating.panelDegradationPerYear,
  });
  const worst = paybackYears({
    upfrontPkr: upfrontHigh,
    year1BenefitPkr: grossBenefit,
    cleaningPerYearPkr: cleaningHigh,
    inverterReplacementYear: costs.operating.inverterReplacementYears[0],
    inverterCostPkr: invHigh,
    degradationPerYear: costs.operating.panelDegradationPerYear,
  });

  return {
    kwp,
    installedCostPkr: cost.installedPkr,
    upfrontCostPkr: [upfrontLow, upfrontHigh],
    annualGenerationKwh: Math.round(annualGenerationKwh),
    annualSelfConsumedKwh: Math.round(annualSelfConsumedKwh),
    annualExportedKwh: Math.round(annualExportedKwh),
    annualSelfConsumptionRatio:
      annualGenerationKwh > 0 ? annualSelfConsumedKwh / annualGenerationKwh : 0,
    annualBillSavingPkr: Math.round(bestSaving),
    annualExportCreditPkr: Math.round(annualExportCreditPkr),
    annualOperatingCostPkr: Math.round((cleaningLow + cleaningHigh) / 2),
    annualNetBenefitPkr: Math.round(grossBenefit - (cleaningLow + cleaningHigh) / 2),
    paybackYears: [best, worst],
    slabModelUsed: modelUsed,
    monthly: flows,
    provenance: 'estimated',
  };
}

/**
 * Sizes worth assessing.
 *
 * The sanctioned-load ceiling is a Prosumer Regulations condition of applying
 * to the DISCO, so it binds on the grid-tied path only. On the independent path
 * the only limit is what there is real pricing for.
 */
function candidateSizes(household: Household, inputs: AdvisorInputs): number[] {
  const path: SolarPath = inputs.path ?? 'grid_tied';
  const max =
    path === 'grid_tied'
      ? Math.min(inputs.costs.maxQuotableKwp, household.sanctionedLoadKw)
      : inputs.costs.maxQuotableKwp;
  const sizes: number[] = [];
  for (let k = inputs.costs.minQuotableKwp; k <= max + 1e-9; k += 0.5) {
    sizes.push(Math.round(k * 10) / 10);
  }
  return sizes;
}

export function adviseSolar(household: Household, inputs: AdvisorInputs): SolarAdvice {
  if (household.monthlyUnits <= 0) {
    throw new SolarInputError('monthlyUnits', `must be positive, received ${household.monthlyUnits}`);
  }
  const path: SolarPath = inputs.path ?? 'grid_tied';

  const sizes = candidateSizes(household, inputs);
  const assessments = sizes.map((k) => assessSize(k, inputs, household));

  // Eligibility is assessed at the household level using the smallest candidate,
  // so that findings which do not depend on size (phase, grandfathering,
  // transformer saturation) surface even when every size is blocked.
  const eligibility = assessEligibility(
    household,
    sizes[0] ?? inputs.costs.minQuotableKwp,
    inputs.costs,
    { path, batteryKwh: inputs.batteryKwh },
  );
  const blocked = isBlocked(eligibility);

  const payable = assessments.filter((a) => a.paybackYears[1] !== null);

  /**
   * Selection rule: MARGINAL payback. Grow the system while each additional
   * increment still pays for itself inside the budget, and stop at the first
   * increment that does not.
   *
   * Minimising total payback is the obvious rule and it is wrong. Payback is a
   * ratio, and a system small enough that the house absorbs everything has a
   * self-consumption ratio of 1.00, so every unit is worth the full retail
   * rate and the ratio is minimised at the smallest quotable size. That rule
   * recommends 1 kWp to a household using 600 units a month, which nobody
   * installs and which barely moves the bill.
   *
   * Marginal payback expresses the actual thesis. Under net billing the first
   * kilowatt is worth the retail rate because the house absorbs it; the sixth
   * is worth the export credit because it is not there when the house needs
   * it. So keep buying capacity while the incremental capital still earns its
   * return, and stop when it stops. That is the point installers are incented
   * to walk past.
   *
   * The worst-case cost and benefit are used throughout, so the recommendation
   * holds even if prices come in at the top of the range.
   */
  let recommended: SizeAssessment | null = null;
  let reason = '';
  const budget = inputs.paybackBudgetYears ?? DEFAULT_PAYBACK_BUDGET_YEARS;

  if (payable.length > 0) {
    const ordered = [...payable].sort((a, b) => a.kwp - b.kwp);
    // Start from the smallest size that clears the budget on its own, NOT from
    // the smallest size available. Below about 3 kWp fixed costs dominate, so
    // the smallest system usually has the worst payback of any. Requiring it to
    // clear the budget first would reject perfectly good 3 to 5 kWp systems.
    const start = ordered.findIndex((a) => (a.paybackYears[1] as number) <= budget);

    if (start === -1) {
      const bestAvailable = Math.min(...ordered.map((a) => a.paybackYears[1] as number));
      recommended = null;
      reason =
        `No size pays back inside ${budget} years. The best available is about ${bestAvailable} years. ` +
        'At this consumption level your units are cheap, so solar saves little: the saving accrues at ' +
        'whatever rate you currently pay, and a protected household pays the lowest rates in the tariff. ' +
        'Staying under 200 units is worth far more to you than panels are.';
    } else {
      recommended = ordered[start];
      let stoppedAt: number | null = null;
      for (let i = start + 1; i < ordered.length; i++) {
        const prev = ordered[i - 1];
        const cur = ordered[i];
        const deltaCost = cur.upfrontCostPkr[1] - prev.upfrontCostPkr[1];
        const deltaBenefit = cur.annualNetBenefitPkr - prev.annualNetBenefitPkr;
        const marginal = deltaBenefit > 0 ? deltaCost / deltaBenefit : Infinity;
        if (marginal > budget) {
          stoppedAt = cur.kwp;
          break;
        }
        recommended = cur;
      }
      const surplusFate =
        path === 'grid_tied'
          ? 'the surplus is exported at about a third of what you pay to buy a unit back'
          : 'the surplus has nowhere to go and is simply thrown away';
      const ceilingName =
        path === 'grid_tied'
          ? 'the largest size your sanctioned load allows'
          : 'the largest size there is real pricing for';
      reason =
        stoppedAt !== null
          ? `${recommended.kwp} kWp. Going up to ${stoppedAt} kWp costs more than the extra generation ` +
            `is worth, because past this size the house stops absorbing the output during the day and ` +
            `${surplusFate}.`
          : `${recommended.kwp} kWp, ${ceilingName}. Every increment up to it still pays for itself.`;
    }
  } else {
    reason =
      'No system size pays back within 25 years at this consumption level. At low consumption the ' +
      'saving accrues at a low slab rate, and export is worth about a third of what self-consumption ' +
      'is worth.';
  }

  const nonMonotonic = findNonMonotonicAnchors(inputs.costs.anchors);

  const assumptions: string[] = [
    `Generation from measured monthly PVOUT for ${inputs.resource.name}, rooftop-derated. ` +
      'Individual roofs vary with tilt, orientation, shading and how often panels are cleaned.',
    'Household load shape is SYNTHETIC and uncalibrated. It sets how much of the output your house ' +
      'absorbs, which is the single biggest driver of every figure here.',
    path === 'grid_tied'
      ? `Export credited at Rs ${inputs.costs.exportCreditPkrPerUnit}/unit under net billing ` +
        `(range Rs ${inputs.costs.exportCreditRangePkr[0]} to ${inputs.costs.exportCreditRangePkr[1]}). ` +
        'NEPRA can revise this, which would change the payback.'
      : 'Nothing is sold back on this path, so the export rate does not enter the figures at all. ' +
        'Anything the house cannot use at the moment it is made is wasted. NEPRA can revise the ' +
        'export rate at any time, which is one reason not to build a plan around it.',
    `Equipment prices dated ${inputs.costs.priceDate}, from vendor and aggregator sources, not quotes. ` +
      'Get three itemised quotes before deciding anything.',
    'Payback includes panel cleaning, inverter replacement and panel degradation. It excludes taxes ' +
      'and levies on the bill, so the real saving is somewhat larger than shown.',
    inputs.slabModelPolicy === 'conservative'
      ? 'Where the notified tariff is ambiguous about how slabs are priced, the interpretation giving ' +
        'the SMALLER saving is used. Real figures are likely to be better than shown, not worse.'
      : `Slab pricing fixed to the ${inputs.slabModelPolicy} interpretation.`,
  ];
  const assumptionsUr: string[] = [
    `بجلی کی پیداوار ${cityLabel(inputs.resource.name, 'ur')} کے ماپے ہوئے ماہانہ PVOUT سے، چھت کے لیے کم کر کے۔ ` +
      'ہر چھت جھکاؤ، رخ، سائے اور پینل کتنی بار صاف ہوتے ہیں، اس کے ساتھ مختلف ہوتی ہے۔',
    'گھر کے استعمال کا پروفائل مصنوعی (SYNTHETIC) ہے اور اس کی جانچ نہیں ہوئی۔ اسی سے طے ہوتا ہے کہ ' +
      'آپ کا گھر پیداوار کا کتنا حصہ خود جذب کرتا ہے، اور یہاں کے ہر ہندسے پر سب سے بڑا اثر اسی کا ہے۔',
    path === 'grid_tied'
      ? `نیٹ بلنگ کے تحت واپس بیچی گئی بجلی فی یونٹ Rs ${inputs.costs.exportCreditPkrPerUnit} پر شمار کی ` +
        `گئی ہے (حد Rs ${inputs.costs.exportCreditRangePkr[0]} سے ${inputs.costs.exportCreditRangePkr[1]})۔ ` +
        'نیپرا یہ بدل سکتا ہے، جس سے لاگت پوری ہونے کا وقت بدل جائے گا۔'
      : 'اس راستے میں کچھ واپس نہیں بیچا جاتا، اس لیے ایکسپورٹ کا ریٹ ان ہندسوں میں آتا ہی نہیں۔ جو بجلی ' +
        'بنتے وقت گھر استعمال نہ کر سکے وہ ضائع ہو جاتی ہے۔ نیپرا ایکسپورٹ کا ریٹ کبھی بھی بدل سکتا ہے، ' +
        'اور یہ ایک وجہ ہے کہ اس پر منصوبہ نہ بنایا جائے۔',
    `سامان کی قیمتیں ${inputs.costs.priceDate} کی ہیں، دکانداروں اور ایگریگیٹرز کے ذرائع سے، باقاعدہ ` +
      'قیمت ناموں سے نہیں۔ کوئی بھی فیصلہ کرنے سے پہلے تین تفصیلی قیمت نامے لے لیں۔',
    'لاگت پوری ہونے کے حساب میں پینلوں کی صفائی، انورٹر کی تبدیلی اور پینلوں کی گھستی کارکردگی شامل ہے۔ ' +
      'اس میں بل کے ٹیکس اور لیویز شامل نہیں، اس لیے اصل بچت دکھائی گئی بچت سے کچھ زیادہ ہے۔',
    inputs.slabModelPolicy === 'conservative'
      ? 'جہاں نوٹیفائیڈ ٹیرف سلیب کی قیمت کے بارے میں واضح نہیں، وہاں وہ تعبیر لی گئی ہے جو کم بچت دیتی ' +
        'ہے۔ اصل ہندسے دکھائے گئے سے بہتر ہونے کا امکان ہے، برے نہیں۔'
      : `سلیب کی قیمت ${inputs.slabModelPolicy} تعبیر پر رکھی گئی ہے۔`,
  ];

  if (nonMonotonic.length > 0) {
    assumptionsUr.push(
      `${nonMonotonic.map((a) => `${a.kwp} kWp`).join('، ')} پر لاگت کے اعداد آپس میں نہیں ملتے، ` +
        'جہاں فی واٹ لاگت سائز بڑھنے کے ساتھ گرنے کے بجائے بڑھ رہی ہے۔ یہ تقریباً یقیناً مختلف دکانداروں ' +
        'کے ذرائع کا نتیجہ ہے، مارکیٹ کا کوئی اصل رجحان نہیں۔ ان سائزوں کے قریب موازنے احتیاط سے دیکھیں۔',
    );
    assumptions.push(
      `Cost data is internally inconsistent at ${nonMonotonic.map((a) => `${a.kwp} kWp`).join(', ')}, ` +
        'where per-watt cost rises with size instead of falling. Almost certainly different vendor ' +
        'sources rather than a real market effect. Treat comparisons near those sizes with caution.',
    );
  }

  if (path === 'independent') {
    assumptionsUr.push(
      'یہ راستہ یہ فرض کرتا ہے کہ آپ ڈسکو کو کبھی درخواست نہیں دیں گے، اس لیے یہاں کی کوئی چیز آپ کے ' +
        'سینکشنڈ لوڈ، کنکشن کے فیز یا ٹرانسفارمر کی حالت پر منحصر نہیں۔ اس کا یہ مطلب بھی ہے کہ اندھیرے ' +
        'کے بعد استعمال ہونے والا ہر یونٹ آپ خریدتے رہیں گے۔',
    );
    assumptions.push(
      'This path assumes you never apply to the DISCO, so nothing here depends on your sanctioned ' +
        'load, your connection phase or the state of your transformer. It also means you keep buying ' +
        'every unit you use after dark.',
    );
  }

  return {
    household,
    path,
    eligibility,
    canRecommend: !blocked && recommended !== null,
    sizes: assessments,
    recommended: blocked ? null : recommended,
    recommendationReason: blocked
      ? 'A blocking eligibility finding applies, so no size is recommended. See the findings above.'
      : reason,
    assumptions,
    assumptionsUr,
    provenance: 'estimated',
  };
}

/**
 * Is adding to an array that is already on the roof worth it?
 *
 * A different question from "what size should I buy", and it has to be answered
 * differently. What the household already spent is sunk: it is not recoverable
 * and it does not change what the next panel earns. So only the increment is
 * priced, against only the extra generation it brings in.
 *
 * The same marginal-payback rule then applies, walking up in 0.5 kWp steps from
 * the existing size and stopping at the first step that does not pay.
 */
export function assessExpansion(
  household: Household,
  inputs: AdvisorInputs,
  advice: SolarAdvice,
): ExpansionAssessment | null {
  const from = household.existingSystem?.kwp;
  if (from === undefined || from <= 0) return null;

  const budget = inputs.paybackBudgetYears ?? DEFAULT_PAYBACK_BUDGET_YEARS;
  const { costs } = inputs;
  const clamp = (k: number) => Math.min(Math.max(k, costs.minQuotableKwp), costs.maxQuotableKwp);

  // Hardware is priced through the same curve at both ends and differenced. An
  // existing array below the smallest priced size is costed as if it were that
  // size, which understates the increment slightly; there is no published price
  // below it to do better with.
  const costAt = (k: number) => installedCost(clamp(k), costs).installedPkr;
  const baseCost = costAt(from);
  const baseBenefit = annualNetBenefitAt(from, inputs, household);

  const larger = [...advice.sizes].filter((s) => s.kwp > from + 1e-9).sort((a, b) => a.kwp - b.kwp);
  if (larger.length === 0) {
    return {
      fromKwp: from,
      toKwp: null,
      addedKwp: 0,
      incrementalCostPkr: [0, 0],
      incrementalAnnualBenefitPkr: 0,
      incrementalPaybackYears: [null, null],
      clearsBudget: false,
      ceilingReached: true,
    };
  }

  const incrementalFor = (to: SizeAssessment) => {
    const cost: [number, number] = [
      Math.max(0, to.installedCostPkr[0] - baseCost[0]),
      Math.max(0, to.installedCostPkr[1] - baseCost[1]),
    ];
    const benefit = to.annualNetBenefitPkr - baseBenefit;
    const deg = costs.operating.panelDegradationPerYear;
    // Cleaning is netted out at both ends of the difference, and half a
    // kilowatt of panel does not move it. The inverter does: extra capacity
    // needs extra inverter, charged on the same kWp/5 scaling assessSize uses.
    const invScale = Math.max(0, to.kwp - from) / 5;
    const years: [number | null, number | null] = [
      paybackYears({
        upfrontPkr: cost[0],
        year1BenefitPkr: benefit,
        cleaningPerYearPkr: 0,
        inverterReplacementYear: costs.operating.inverterReplacementYears[1],
        inverterCostPkr: costs.operating.inverterCostPkr[0] * invScale,
        degradationPerYear: deg,
      }),
      paybackYears({
        upfrontPkr: cost[1],
        year1BenefitPkr: benefit,
        cleaningPerYearPkr: 0,
        inverterReplacementYear: costs.operating.inverterReplacementYears[0],
        inverterCostPkr: costs.operating.inverterCostPkr[1] * invScale,
        degradationPerYear: deg,
      }),
    ];
    return { cost, benefit, years };
  };

  // Climb while each step still pays, exactly as the whole-system sweep does.
  let best: SizeAssessment | null = null;
  let prevKwp = from;
  let prevBenefit = baseBenefit;
  let prevCost = baseCost;
  for (const cand of larger) {
    const dCost = cand.installedCostPkr[1] - prevCost[1];
    const dBenefit = cand.annualNetBenefitPkr - prevBenefit;
    const marginal = dBenefit > 0 ? dCost / dBenefit : Infinity;
    if (marginal > budget) break;
    best = cand;
    prevKwp = cand.kwp;
    prevBenefit = cand.annualNetBenefitPkr;
    prevCost = cand.installedCostPkr;
  }
  void prevKwp;

  const target = best ?? larger[0];
  const inc = incrementalFor(target);
  return {
    fromKwp: from,
    toKwp: target.kwp,
    addedKwp: Math.round((target.kwp - from) * 10) / 10,
    incrementalCostPkr: inc.cost,
    incrementalAnnualBenefitPkr: Math.round(inc.benefit),
    incrementalPaybackYears: inc.years,
    clearsBudget: best !== null && inc.years[1] !== null && inc.years[1] <= budget,
    ceilingReached: false,
  };
}

/**
 * Best (array, battery) pair, swept jointly.
 *
 * THE THING THAT MUST NOT BE MISSED: array size and battery size cannot be
 * optimised separately. A battery makes a larger array worth buying, because
 * surplus stops being wasted, so picking the best array first and then asking
 * whether to add a battery understates both. The sweep runs over the product of
 * the two.
 *
 * The marginal-payback budget is applied across the grid exactly as it is
 * applied along the array axis alone: climb while each increment still pays for
 * itself, stop at the first that does not.
 *
 * Array size is monotone in battery size by construction. Battery cost does not
 * vary with kWp, so it cancels out of every array-axis marginal ratio, while
 * battery value can only add to the benefit of a larger array. A battery
 * therefore never makes the recommended array smaller.
 */
export function sweepWithStorage(household: Household, inputs: AdvisorInputs): StorageSweep {
  const path: SolarPath = inputs.path ?? 'grid_tied';
  const budget = inputs.paybackBudgetYears ?? DEFAULT_PAYBACK_BUDGET_YEARS;
  const sizes = candidateSizes(household, inputs);
  const { costs } = inputs;

  const optionAt = (kwp: number, capacityKwh: number): StorageOption => {
    const system = assessSize(kwp, { ...inputs, batteryKwh: capacityKwh }, household);
    const battery = assessBattery({ household, inputs, kwp, capacityKwh, path });
    const totalUpfrontPkr: [number, number] = [
      system.upfrontCostPkr[0] + (battery?.upfrontCostPkr[0] ?? 0),
      system.upfrontCostPkr[1] + (battery?.upfrontCostPkr[1] ?? 0),
    ];
    const totalAnnualBenefitPkr = system.annualNetBenefitPkr + (battery?.annualValuePkr ?? 0);
    return {
      kwp,
      capacityKwh,
      system,
      battery,
      totalUpfrontPkr,
      totalAnnualBenefitPkr,
      totalPaybackYears: [
        paybackYears({
          upfrontPkr: totalUpfrontPkr[0],
          year1BenefitPkr: totalAnnualBenefitPkr,
          cleaningPerYearPkr: costs.operating.cleaningPerYearPkr[0],
          inverterReplacementYear: costs.operating.inverterReplacementYears[1],
          inverterCostPkr: costs.operating.inverterCostPkr[0] * (kwp / 5),
          degradationPerYear: costs.operating.panelDegradationPerYear,
        }),
        paybackYears({
          upfrontPkr: totalUpfrontPkr[1],
          year1BenefitPkr: totalAnnualBenefitPkr,
          cleaningPerYearPkr: costs.operating.cleaningPerYearPkr[1],
          inverterReplacementYear: costs.operating.inverterReplacementYears[0],
          inverterCostPkr: costs.operating.inverterCostPkr[1] * (kwp / 5),
          degradationPerYear: costs.operating.panelDegradationPerYear,
        }),
      ],
    };
  };

  const options: StorageOption[] = [];

  for (const capacityKwh of BATTERY_STEPS_KWH) {
    let chosen: StorageOption | null = null;
    let prev: StorageOption | null = null;

    for (const kwp of sizes) {
      const cand = optionAt(kwp, capacityKwh);

      if (chosen === null) {
        // Same rule as the array-only sweep: start at the smallest size that
        // clears the budget on its own, since below about 3 kWp fixed costs
        // dominate and the smallest system has the worst payback of any.
        if (cand.totalPaybackYears[1] !== null && cand.totalPaybackYears[1] <= budget) {
          chosen = cand;
          prev = cand;
        }
        continue;
      }

      const dCost = cand.totalUpfrontPkr[1] - prev!.totalUpfrontPkr[1];
      const dBenefit = cand.totalAnnualBenefitPkr - prev!.totalAnnualBenefitPkr;
      const marginal = dBenefit > 0 ? dCost / dBenefit : Infinity;
      if (marginal > budget) break;
      chosen = cand;
      prev = cand;
    }

    if (chosen) options.push(chosen);
  }

  const batteryFree = options.find((o) => o.capacityKwh === 0) ?? null;

  // Now walk the battery axis under the same rule, starting from no storage.
  let best = batteryFree;
  if (best) {
    for (const cand of options.filter((o) => o.capacityKwh > 0).sort((a, b) => a.capacityKwh - b.capacityKwh)) {
      const dCost = cand.totalUpfrontPkr[1] - best!.totalUpfrontPkr[1];
      const dBenefit = cand.totalAnnualBenefitPkr - best!.totalAnnualBenefitPkr;
      const marginal = dBenefit > 0 ? dCost / dBenefit : Infinity;
      if (marginal > budget) break;
      best = cand;
    }
  } else {
    best = options[0] ?? null;
  }

  /**
   * The cheapest storage worth showing even when it does not pay back.
   *
   * `solar-costs.json` is explicit that a battery rarely pays for itself on bill
   * savings alone and pays for itself in outage coverage. So it is always
   * offered, labelled for what it is. Outage coverage is NOT monetised; there
   * is no defensible number for what an evening of light is worth, and inventing
   * one would make the payback look like a fact.
   */
  const smallestStep = BATTERY_STEPS_KWH.find((k) => k > 0) ?? 5;
  const reliabilityOnly =
    best === null || best.capacityKwh > 0 ? null : optionAt(best.kwp, smallestStep);

  return { best, batteryFree, reliabilityOnly, options };
}

/**
 * Both paths, assessed against the same household, plus a plain verdict.
 *
 * They are computed independently rather than one being derived from the other,
 * because they differ in the size ceiling, in what the surplus is worth and in
 * which regulatory findings apply. Nothing carries across.
 */
export function adviseSolarBothPaths(household: Household, inputs: AdvisorInputs): BothPathsAdvice {
  const gridTied = adviseSolar(household, { ...inputs, path: 'grid_tied' });
  const independent = adviseSolar(household, { ...inputs, path: 'independent' });

  // An existing array is almost always grid-tied, and expansion is judged on the
  // path it already sits on.
  const existingPath = household.existingSystem?.path ?? 'grid_tied';
  const expansion = assessExpansion(
    household,
    inputs,
    existingPath === 'grid_tied' ? gridTied : independent,
  );
  const grandfathering = grandfatheringLoss(household, gridTied, inputs.costs, expansion);

  return {
    gridTied,
    independent,
    comparison: buildComparison({ household, gridTied, independent, expansion, grandfathering }),
  };
}

export { DAYS_IN_MONTH };
