import { NET_BILLING_START, agreementDateOf } from './eligibility';
import type {
  ExpansionAssessment,
  GrandfatheringLoss,
  Household,
  PathComparison,
  SolarAdvice,
  SolarCosts,
  SolarVerdict,
} from './types';

/**
 * The verdict.
 *
 * WHY THIS EXISTS SEPARATELY FROM THE ADVISOR: the advisor answers "what size",
 * which is a number. A household that has never bought solar before does not
 * want a number first, it wants to be told whether to do this at all, and if
 * not, why not. The two are different jobs and the second one is mostly writing.
 *
 * Copy rules, applied throughout this file:
 * - short sentences;
 * - "the units you use at home", never "self-consumption ratio";
 * - "sold back to the grid", never "exported";
 * - the single main reason goes in the first sentence, before any figure;
 * - Urdu alongside English, as the rest of the page already does.
 */

const rs = (n: number) => `Rs ${Math.round(n).toLocaleString('en-US')}`;

function paybackPhrase(years: readonly [number | null, number | null]): string {
  const [best, worst] = years;
  if (best === null || worst === null) return 'a very long time';
  // Always a range. A single payback figure implies a precision that a modelled
  // load shape and a price band cannot support.
  return best === worst ? `about ${best} years` : `${best} to ${worst} years`;
}

function paybackPhraseUr(years: readonly [number | null, number | null]): string {
  const [best, worst] = years;
  if (best === null || worst === null) return 'بہت لمبے عرصے';
  return best === worst ? `تقریباً ${best} سال` : `${best} سے ${worst} سال`;
}

/**
 * Units sold back each month, from the household's own bill where they gave it
 * and modelled from the array size where they did not.
 *
 * The provenance flips with the source. A modelled export figure drives a
 * modelled rupee loss, and labelling that 'derived' would dress up a guess.
 */
export function estimateMonthlyExport(household: Household, gridTied: SolarAdvice): {
  monthlyExportKwh: number;
  provenance: 'measured' | 'estimated';
} {
  const stated = household.existingSystem?.monthlyExportKwh;
  if (stated !== undefined && stated > 0) {
    return { monthlyExportKwh: stated, provenance: 'measured' };
  }
  const existingKwp = household.existingSystem?.kwp ?? 0;
  // Nearest assessed size to the array that is actually on the roof.
  const nearest = [...gridTied.sizes].sort(
    (a, b) => Math.abs(a.kwp - existingKwp) - Math.abs(b.kwp - existingKwp),
  )[0];
  const annual = nearest ? nearest.annualExportedKwh : 0;
  return { monthlyExportKwh: annual / 12, provenance: 'estimated' };
}

export function grandfatheringLoss(
  household: Household,
  gridTied: SolarAdvice,
  costs: SolarCosts,
  expansion: ExpansionAssessment | null,
): GrandfatheringLoss | null {
  const agreementDate = agreementDateOf(household);
  if (!agreementDate || agreementDate >= NET_BILLING_START) return null;
  if ((household.existingSystem?.path ?? 'grid_tied') !== 'grid_tied') return null;

  const oldRate = costs.netMeteringRatePkrPerUnit;
  const newRate = costs.exportCreditPkrPerUnit;
  const { monthlyExportKwh, provenance } = estimateMonthlyExport(household, gridTied);
  const annualLossPkr = monthlyExportKwh * 12 * (oldRate - newRate);
  const gain = expansion && expansion.clearsBudget ? expansion.incrementalAnnualBenefitPkr : null;

  return {
    agreementDate,
    monthlyExportKwh,
    oldRatePkrPerUnit: oldRate,
    newRatePkrPerUnit: newRate,
    annualLossPkr,
    annualGainFromExpansionPkr: gain,
    lossExceedsGain: gain === null ? null : annualLossPkr > gain,
    provenance,
  };
}

interface VerdictInput {
  readonly household: Household;
  readonly gridTied: SolarAdvice;
  readonly independent: SolarAdvice;
  readonly expansion: ExpansionAssessment | null;
  readonly grandfathering: GrandfatheringLoss | null;
}

function installerCaveat(): string {
  return (
    'An installer will probably quote you something bigger than this. Since February 2026 a unit you ' +
    'use at home is worth three to four times a unit you sell back, so the extra panels earn much ' +
    'less than the first ones do.'
  );
}

function installerCaveatUr(): string {
  return (
    'انسٹالر شاید آپ کو اس سے بڑا سسٹم بتائے گا۔ فروری 2026 سے جو یونٹ آپ گھر میں استعمال کرتے ہیں وہ ' +
    'واپس بیچے گئے یونٹ سے تین سے چار گنا زیادہ قیمتی ہے، اس لیے زائد پینل پہلے والوں کے مقابلے میں ' +
    'بہت کم کماتے ہیں۔'
  );
}

export function buildComparison(input: VerdictInput): PathComparison {
  const { household, gridTied, independent, expansion, grandfathering } = input;
  const hasExisting = (household.existingSystem?.kwp ?? 0) > 0;

  const pick = (
    verdict: SolarVerdict,
    headline: string,
    headlineUr: string,
    body: string[],
    bodyUr: string[],
    path: PathComparison['recommendedPath'],
  ): PathComparison => ({
    verdict,
    headline,
    headlineUr,
    body,
    bodyUr,
    recommendedPath: path,
    grandfathering,
    expansion,
  });

  // 1. Grandfathered. Checked first because it outranks everything: the money
  //    at stake is money the household already has, not money it might make.
  if (grandfathering) {
    const gain = grandfathering.annualGainFromExpansionPkr;
    const body = [
      `You signed up on ${grandfathering.agreementDate}, before the rules changed on ${NET_BILLING_START}. ` +
        `That means you are still paid Rs ${grandfathering.oldRatePkrPerUnit} for every unit you sell back. ` +
        `Everyone signing up today gets Rs ${grandfathering.newRatePkrPerUnit}.`,
      `You sell back about ${Math.round(grandfathering.monthlyExportKwh)} units a month. At the old rate ` +
        `that is worth about ${rs(grandfathering.annualLossPkr)} a year more than it would be at the new one. ` +
        'Add a single panel and you move onto the new rate, and that money is gone.',
      gain === null
        ? 'Adding more panels would not pay for itself anyway, so there is nothing on the other ' +
          'side of the ledger. This one is not close.'
        : grandfathering.lossExceedsGain
          ? `Adding more panels would bring in about ${rs(gain)} a year. That is less than the ` +
            `${rs(grandfathering.annualLossPkr)} you would give up, so you would be paying for ` +
            'panels in order to end up worse off.'
          : `Adding more panels would bring in about ${rs(gain)} a year, which is more than the ` +
            `${rs(grandfathering.annualLossPkr)} you would give up. So this one is genuinely close, ` +
            'and it is your call rather than ours.',
      // The two sides of that comparison are not equally solid, and saying so
      // is the difference between a number and advice. The rate is on a signed
      // agreement; the gain is modelled from a synthetic load shape.
      gain !== null && !grandfathering.lossExceedsGain
        ? 'One thing to weigh before you decide: the money you give up is certain, because it is a ' +
          'rate on an agreement you have already signed. The money you would gain is our estimate, ' +
          'and it moves with the weather, with how much your house actually uses in the daytime, ' +
          'and with what an installer really charges you. Get three quotes before you give up a ' +
          'rate you cannot get back.'
        : 'You cannot get this rate back once it is gone. Nobody signing up today can have it.',
      grandfathering.provenance === 'estimated'
        ? 'You did not tell us how many units you sell back, so we worked it out from the size of your ' +
          'system. Check the EXPORT or UNITS EXPORTED line on your bill and the figure above will be ' +
          'a lot sharper.'
        : 'That export figure came off your own bill.',
    ];
    const bodyUr = [
      `آپ نے ${grandfathering.agreementDate} کو معاہدہ کیا تھا، ${NET_BILLING_START} کو قواعد بدلنے سے پہلے۔ ` +
        `اس کا مطلب ہے کہ آپ کو ہر واپس بیچے گئے یونٹ کے اب بھی Rs ${grandfathering.oldRatePkrPerUnit} ملتے ہیں۔ ` +
        `آج جو بھی نیا معاہدہ کرے اسے Rs ${grandfathering.newRatePkrPerUnit} ملتے ہیں۔`,
      `آپ مہینے میں تقریباً ${Math.round(grandfathering.monthlyExportKwh)} units واپس بیچتے ہیں۔ پرانے ریٹ پر ` +
        `یہ نئے ریٹ کے مقابلے میں سالانہ تقریباً ${rs(grandfathering.annualLossPkr)} زیادہ بنتے ہیں۔ ` +
        'ایک پینل بھی بڑھایا تو آپ نئے ریٹ پر چلے جائیں گے، اور یہ پیسہ ختم۔',
      gain === null
        ? 'مزید پینل لگانے کی لاگت ویسے بھی پوری نہیں ہوتی، اس لیے دوسری طرف کچھ ہے ہی نہیں۔ اس میں کوئی ابہام نہیں۔'
        : grandfathering.lossExceedsGain
          ? `مزید پینل سالانہ تقریباً ${rs(gain)} لائیں گے۔ یہ ان ${rs(grandfathering.annualLossPkr)} سے کم ہے ` +
            'جو آپ چھوڑ رہے ہوں گے، یعنی آپ پینلوں پر پیسہ لگا کر پہلے سے برے حال میں پہنچ جائیں گے۔'
          : `مزید پینل سالانہ تقریباً ${rs(gain)} لائیں گے، جو ان ${rs(grandfathering.annualLossPkr)} سے زیادہ ہے ` +
            'جو آپ چھوڑ رہے ہوں گے۔ تو یہ فیصلہ واقعی قریب کا ہے، اور یہ آپ کا فیصلہ ہے، ہمارا نہیں۔',
      gain !== null && !grandfathering.lossExceedsGain
        ? 'فیصلہ کرنے سے پہلے ایک بات تولنے کی ہے: جو پیسہ آپ چھوڑ رہے ہیں وہ یقینی ہے، کیونکہ وہ ایک ایسے ' +
          'معاہدے کا ریٹ ہے جس پر آپ دستخط کر چکے ہیں۔ جو پیسہ آپ کمائیں گے وہ ہمارا اندازہ ہے، اور وہ موسم ' +
          'کے ساتھ، دن میں آپ کے گھر کے اصل استعمال کے ساتھ، اور انسٹالر کی اصل قیمت کے ساتھ بدلتا ہے۔ ایسا ' +
          'ریٹ چھوڑنے سے پہلے تین جگہ سے قیمت پوچھ لیں جو دوبارہ نہیں ملے گا۔'
        : 'یہ ریٹ ایک بار گیا تو واپس نہیں آئے گا۔ آج کوئی نیا معاہدہ کرنے والا اسے نہیں لے سکتا۔',
      grandfathering.provenance === 'estimated'
        ? 'آپ نے یہ نہیں بتایا کہ آپ کتنے units واپس بیچتے ہیں، اس لیے ہم نے یہ آپ کے سسٹم کے سائز سے نکالا ہے۔ ' +
          'اپنے بل پر EXPORT یا UNITS EXPORTED والی سطر دیکھ لیں، اوپر والا ہندسہ کہیں زیادہ درست ہو جائے گا۔'
        : 'یہ ایکسپورٹ کا ہندسہ آپ کے اپنے بل سے آیا ہے۔',
    ];
    // The verdict code does not soften when the gain wins on paper. The
    // regulation is unchanged, the forfeit is permanent, and the finding stays
    // blocking. What changes is the headline, which must not tell someone their
    // old rate is worth more when the arithmetic above says it is not.
    const closeCall = gain !== null && grandfathering.lossExceedsGain === false;
    return pick(
      'expand_forfeits_grandfathering',
      closeCall
        ? 'Before you add anything, know that you would permanently give up your old buyback rate.'
        : 'Leave your system alone. Your old rate is worth more than more panels.',
      closeCall
        ? 'کچھ بھی بڑھانے سے پہلے جان لیں کہ آپ کا پرانا ریٹ ہمیشہ کے لیے ختم ہو جائے گا۔'
        : 'اپنے موجودہ سسٹم کو نہ بدلیں۔ آپ کا پرانا ریٹ نئے پینلوں سے زیادہ قیمتی ہے۔',
      body,
      bodyUr,
      null,
    );
  }

  // 2. Already has an array. The question is the increment, not the system.
  if (hasExisting) {
    const from = household.existingSystem!.kwp;
    if (expansion && expansion.clearsBudget && expansion.toKwp !== null) {
      return pick(
        'expand',
        `Adding about ${expansion.addedKwp} kW more is worth it.`,
        'مزید پینل لگانا فائدہ مند ہے۔',
        [
          `You have ${from} kW now. Going to ${expansion.toKwp} kW costs ` +
            `${rs(expansion.incrementalCostPkr[0])} to ${rs(expansion.incrementalCostPkr[1])} for the extra ` +
            'panels alone. What you already paid for the old ones does not come into it.',
          `The new panels alone bring in about ${rs(expansion.incrementalAnnualBenefitPkr)} a year, so they ` +
            `pay for themselves in ${paybackPhrase(expansion.incrementalPaybackYears)}.`,
          installerCaveat(),
        ],
        [
          `آپ کے پاس اس وقت ${from} kW ہے۔ ${expansion.toKwp} kW تک جانے میں صرف زائد پینلوں کا ` +
            `${rs(expansion.incrementalCostPkr[0])} سے ${rs(expansion.incrementalCostPkr[1])} خرچ آتا ہے۔ ` +
            'پرانے پینلوں پر جو خرچ ہو چکا اس کا اس حساب سے کوئی تعلق نہیں۔',
          `اکیلے نئے پینل سالانہ تقریباً ${rs(expansion.incrementalAnnualBenefitPkr)} لاتے ہیں، یعنی ان کی ` +
            `لاگت ${paybackPhraseUr(expansion.incrementalPaybackYears)} میں پوری ہو جاتی ہے۔`,
          installerCaveatUr(),
        ],
        gridTied.path,
      );
    }
    // Two different reasons not to expand, and they must not be told in the
    // same words. Hitting the sanctioned-load ceiling is a permission problem
    // with a known fix; the economics running out is not.
    const ceiling = expansion?.ceilingReached ?? false;
    return pick(
      'do_not_expand',
      ceiling
        ? `You are already at the largest system you are allowed. Adding more is not an option.`
        : 'You already have enough panels. More would mostly go to waste.',
      ceiling
        ? 'آپ پہلے ہی زیادہ سے زیادہ اجازت شدہ سائز پر ہیں۔'
        : 'آپ کے پاس پہلے ہی کافی پینل ہیں۔ مزید لگانے کا فائدہ نہیں۔',
      ceiling
        ? [
            `Your ${from} kW system is at the ceiling set by your sanctioned load. To go bigger you ` +
              'would have to apply to your electricity company for a load extension first, and pay ' +
              'for it.',
            'Before you do that, check whether the extra panels would earn anything. Power your house ' +
              'is not using at that moment is sold back at about a third of what you pay to buy a ' +
              'unit, so a bigger system earns much less per panel than your first one did.',
          ]
        : [
            `Your ${from} kW system already covers most of what you use during the day, which is the ` +
              'part solar is good at.',
            'Extra panels would make their power in the middle of the day, when your house has ' +
              'already taken what it needs. The rest gets sold back at about a third of what you pay ' +
              'to buy a unit, so it takes a long time to pay for itself.',
            'Spend the money on cutting your evening use instead. That is where your units actually go.',
          ],
      ceiling
        ? [
            `آپ کا ${from} kW کا سسٹم اس حد پر ہے جو آپ کے سینکشنڈ لوڈ سے طے ہوتی ہے۔ اس سے بڑا کرنے کے لیے ` +
              'پہلے اپنی بجلی کمپنی سے لوڈ بڑھوانے کی درخواست کرنا ہوگی، اور اس کا خرچ بھی دینا ہوگا۔',
            'یہ کرنے سے پہلے دیکھ لیں کہ زائد پینل کچھ کمائیں گے بھی یا نہیں۔ جو بجلی اس وقت آپ کا گھر ' +
              'استعمال نہیں کر رہا وہ اس کے تقریباً ایک تہائی پر واپس بکتی ہے جو آپ خریدنے پر دیتے ہیں، اس لیے ' +
              'بڑا سسٹم فی پینل آپ کے پہلے سسٹم سے کہیں کم کماتا ہے۔',
          ]
        : [
            `آپ کا ${from} kW کا سسٹم دن کے وقت کا زیادہ تر استعمال پہلے ہی پورا کر دیتا ہے، اور سولر اسی ` +
              'میں اچھا ہے۔',
            'زائد پینل دوپہر میں بجلی بنائیں گے، جب آپ کا گھر اپنی ضرورت پہلے ہی لے چکا ہوگا۔ باقی اس کے ' +
              'تقریباً ایک تہائی پر واپس بک جاتی ہے جو آپ خریدنے پر دیتے ہیں، اس لیے لاگت پوری ہونے میں بہت ' +
              'وقت لگتا ہے۔',
            'یہ پیسہ شام کا استعمال کم کرنے پر لگائیں۔ آپ کے units اصل میں وہیں جاتے ہیں۔',
          ],
      null,
    );
  }

  // 3. No existing array. Grid-tied first, since it is worth more when allowed.
  const g = gridTied.recommended;
  const i = independent.recommended;

  /**
   * A single-phase connection does not block grid-tied outright, it prices it:
   * the upgrade is carried as a cost and a warning, deliberately, because
   * ending the conversation at "you cannot" would be false. But it does mean
   * the household cannot apply today, while the independent path is open now.
   * That is a different recommendation and it has to be said in different words.
   *
   * 'unknown' is not treated the same. It may well be three-phase, and the
   * answer is printed on the bill, so the honest response is to recommend the
   * grid-tied system and tell them to check.
   */
  const needsPhaseUpgrade = household.connectionPhase === 'single';

  if (needsPhaseUpgrade && independent.canRecommend && i) {
    const upgrade = gridTied.eligibility.find((f) => f.code === 'SINGLE_PHASE_CONNECTION');
    const cost = upgrade?.impliedCostPkr;
    return pick(
      'install_independent_only',
      `You can put up a ${i.kwp} kW system today, but not one that sells power back.`,
      'آپ آج ہی سولر لگا سکتے ہیں، لیکن بجلی واپس بیچنے والا نہیں۔',
      [
        'Selling power back to the grid is only open to three-phase connections, and yours is single ' +
          'phase. A system that just runs your own house is not. You can install that now, without ' +
          'applying to your electricity company and without waiting for anyone.',
        `It costs ${rs(i.upfrontCostPkr[0])} to ${rs(i.upfrontCostPkr[1])} and pays for itself in ` +
          `${paybackPhrase(i.paybackYears)}.`,
        'What you give up: anything the panels make that your house is not using at that moment is ' +
          'wasted, because there is nowhere to send it. And with no battery you get nothing after ' +
          'dark, so you keep your meter and you keep paying an evening bill.',
        cost
          ? `If you want to sell power back, you would first have to upgrade to a three-phase ` +
            `connection. That is roughly ${rs(cost[0])} to ${rs(cost[1])} on top, and that figure is ` +
            'a placeholder, not a quote. Ask your electricity company what they would charge you.'
          : 'If you want to sell power back, you would first have to upgrade to a three-phase ' +
            'connection. Ask your electricity company what they would charge you.',
        installerCaveat(),
      ],
      [
        'بجلی گرڈ کو واپس بیچنا صرف تھری فیز کنکشن والوں کے لیے ہے، اور آپ کا سنگل فیز ہے۔ جو سسٹم صرف ' +
          'آپ کا اپنا گھر چلاتا ہے اس پر یہ پابندی نہیں۔ وہ آپ ابھی لگا سکتے ہیں، بجلی کمپنی کو درخواست ' +
          'دیے بغیر اور کسی کا انتظار کیے بغیر۔',
        `اس پر ${rs(i.upfrontCostPkr[0])} سے ${rs(i.upfrontCostPkr[1])} خرچ آتا ہے اور لاگت ` +
          `${paybackPhraseUr(i.paybackYears)} میں پوری ہو جاتی ہے۔`,
        'آپ کیا چھوڑ رہے ہیں: پینل جو بجلی بناتے ہیں اور اس وقت آپ کا گھر استعمال نہیں کر رہا، وہ ضائع ' +
          'ہو جاتی ہے، کیونکہ اسے بھیجنے کی کوئی جگہ نہیں۔ اور بیٹری کے بغیر اندھیرے کے بعد کچھ نہیں ملتا، ' +
          'اس لیے میٹر بھی رہے گا اور شام کا بل بھی۔',
        cost
          ? `اگر آپ بجلی واپس بیچنا چاہتے ہیں تو پہلے تھری فیز کنکشن لینا ہوگا۔ اس پر تقریباً ` +
            `${rs(cost[0])} سے ${rs(cost[1])} مزید لگتا ہے، اور یہ ہندسہ ایک عارضی اندازہ ہے، قیمت نہیں۔ ` +
            'اپنی بجلی کمپنی سے پوچھیں کہ وہ کیا لیں گے۔'
          : 'اگر آپ بجلی واپس بیچنا چاہتے ہیں تو پہلے تھری فیز کنکشن لینا ہوگا۔ اپنی بجلی کمپنی سے ' +
            'پوچھیں کہ وہ اس کا کیا لیں گے۔',
        installerCaveatUr(),
      ],
      'independent',
    );
  }

  if (gridTied.canRecommend && g) {
    return pick(
      'install',
      `Yes. A ${g.kwp} kW system is worth it for you.`,
      'جی ہاں، سولر آپ کے لیے فائدہ مند ہے۔',
      [
        `It costs ${rs(g.upfrontCostPkr[0])} to ${rs(g.upfrontCostPkr[1])} and pays for itself in ` +
          `${paybackPhrase(g.paybackYears)}.`,
        `Your house would use about ${Math.round(g.annualSelfConsumptionRatio * 100)} out of every 100 ` +
          'units it makes. That is the number that decides whether solar is worth it, because the ' +
          'units you use at home are worth far more than the ones you sell back.',
        ...(household.connectionPhase === 'unknown'
          ? [
              'One thing to check first: only three-phase connections can sell power back. Yours is ' +
                'printed on your bill and on the meter. If it turns out to be single phase you can ' +
                'still install, you just cannot sell anything back until you upgrade.',
            ]
          : []),
        installerCaveat(),
      ],
      [
        `اس پر ${rs(g.upfrontCostPkr[0])} سے ${rs(g.upfrontCostPkr[1])} خرچ آتا ہے اور لاگت ` +
          `${paybackPhraseUr(g.paybackYears)} میں پوری ہو جاتی ہے۔`,
        `جو بجلی یہ بناتا ہے اس کے ہر 100 units میں سے تقریباً ` +
          `${Math.round(g.annualSelfConsumptionRatio * 100)} آپ کا گھر خود استعمال کرے گا۔ یہی وہ ہندسہ ہے ` +
          'جس سے طے ہوتا ہے کہ سولر فائدے کا ہے یا نہیں، کیونکہ گھر میں استعمال ہونے والے units واپس بیچے ' +
          'گئے units سے کہیں زیادہ قیمتی ہیں۔',
        ...(household.connectionPhase === 'unknown'
          ? [
              'ایک بات پہلے دیکھ لیں: بجلی صرف تھری فیز کنکشن ہی واپس بیچ سکتے ہیں۔ آپ کا کون سا ہے یہ ' +
                'آپ کے بل پر اور میٹر پر لکھا ہوتا ہے۔ اگر سنگل فیز نکلا تو آپ سولر پھر بھی لگا سکتے ہیں، ' +
                'بس اپ گریڈ کرنے تک کچھ واپس نہیں بیچ سکیں گے۔',
            ]
          : []),
        installerCaveatUr(),
      ],
      'grid_tied',
    );
  }

  if (independent.canRecommend && i) {
    return pick(
      'install_independent_only',
      `You can put up a ${i.kwp} kW system today, but not one that sells power back.`,
      'آپ آج ہی سولر لگا سکتے ہیں، لیکن بجلی واپس بیچنے والا نہیں۔',
      [
        'The rules for selling power back to the grid only allow three-phase connections, and you ' +
          'would have to apply to your electricity company and wait. A system that just runs your ' +
          'own house needs none of that. You can install it now.',
        `It costs ${rs(i.upfrontCostPkr[0])} to ${rs(i.upfrontCostPkr[1])} and pays for itself in ` +
          `${paybackPhrase(i.paybackYears)}.`,
        'What you give up: anything the panels make that your house is not using at that moment is ' +
          'wasted, because there is nowhere to send it. And with no battery you get nothing after ' +
          'dark, so you keep your meter and your evening bill.',
        installerCaveat(),
      ],
      [
        'گرڈ کو بجلی واپس بیچنے کے قواعد صرف تھری فیز کنکشن کی اجازت دیتے ہیں، اور آپ کو بجلی کمپنی کو ' +
          'درخواست دے کر انتظار کرنا پڑے گا۔ جو سسٹم صرف آپ کا اپنا گھر چلاتا ہے اسے اس میں سے کسی چیز ' +
          'کی ضرورت نہیں۔ وہ آپ ابھی لگا سکتے ہیں۔',
        `اس پر ${rs(i.upfrontCostPkr[0])} سے ${rs(i.upfrontCostPkr[1])} خرچ آتا ہے اور لاگت ` +
          `${paybackPhraseUr(i.paybackYears)} میں پوری ہو جاتی ہے۔`,
        'آپ کیا چھوڑ رہے ہیں: پینل جو بجلی بناتے ہیں اور اس وقت آپ کا گھر استعمال نہیں کر رہا، وہ ضائع ' +
          'ہو جاتی ہے، کیونکہ اسے بھیجنے کی کوئی جگہ نہیں۔ اور بیٹری کے بغیر اندھیرے کے بعد کچھ نہیں ملتا، ' +
          'اس لیے میٹر بھی رہے گا اور شام کا بل بھی۔',
        installerCaveatUr(),
      ],
      'independent',
    );
  }

  return pick(
    'not_worth_it',
    'Solar is not worth it for you, because you do not use enough units for it to save much.',
    'آپ کے لیے سولر فائدہ مند نہیں، کیونکہ آپ کے یونٹ پہلے ہی کم ہیں۔',
    [
      'Solar saves you whatever you would have paid for the units it replaces. You use few units, so ' +
        'you are on the cheap rates, so each unit solar makes is not worth much to you.',
      'Panels cost the same whether your bill is large or small. At your bill they would take longer ' +
        'to pay for themselves than they are expected to last well.',
      'Staying under the next unit boundary is worth far more to you than panels are. The steps ' +
        'above show you where that boundary is.',
    ],
    [
      'سولر آپ کو اتنا ہی بچاتا ہے جتنا آپ ان units کا دیتے جو وہ بدل دیتا ہے۔ آپ کے units کم ہیں، اس ' +
        'لیے آپ سستے ریٹ پر ہیں، اس لیے سولر کا بنایا ہوا ہر یونٹ آپ کے لیے زیادہ قیمتی نہیں۔',
      'پینلوں کی قیمت ایک ہی رہتی ہے، بل بڑا ہو یا چھوٹا۔ آپ کے بل پر ان کی لاگت پوری ہونے میں اتنا وقت ' +
        'لگے گا جتنا وہ اچھی حالت میں چلتے بھی نہیں۔',
      'آپ کے لیے اگلی یونٹ کی حد سے نیچے رہنا پینلوں سے کہیں زیادہ فائدے کا ہے۔ اوپر دیے گئے قدم بتاتے ' +
        'ہیں کہ وہ حد کہاں ہے۔',
    ],
    null,
  );
}
