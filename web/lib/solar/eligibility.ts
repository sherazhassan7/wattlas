import type { EligibilityFinding, Household, SolarCosts, SolarPath } from './types';

/**
 * Date net metering was replaced by net billing. Agreements in force on this
 * date keep the old arrangement until they expire.
 */
export const NET_BILLING_START = '2026-02-09';

/**
 * The net-metering buyback rate that agreements in force on NET_BILLING_START
 * keep until they expire, Rs/unit.
 *
 * Close to retail, which is why the old arrangement made a big array sensible
 * and the new one does not. The whole grandfathering warning is the gap between
 * this and the net-billing export credit.
 */
export const NET_METERING_RATE_PKR = 25.9;

/**
 * Cost of upgrading a single-phase domestic connection to three-phase.
 *
 * UNVERIFIED. The DISCO connection charge estimate is quoted case by case and
 * depends on distance to the transformer and whether the service cable and
 * meter board need replacing. This range is a placeholder so that the number
 * appears in the upfront cost rather than being silently omitted, and it is
 * labelled as such in every output. Replace it from a real DISCO estimate.
 */
export const PHASE_UPGRADE_COST_PKR: readonly [number, number] = [25_000, 80_000];

/** The date on the existing agreement, wherever the caller recorded it. */
export function agreementDateOf(household: Household): string | undefined {
  return household.existingSystem?.agreementDate ?? household.existingAgreementDate;
}

export interface EligibilityContext {
  /** Grid-tied unless stated, which is what every pre-existing caller means. */
  readonly path?: SolarPath;
  /** Storage in the proposed system, kWh. Only read on the independent path. */
  readonly batteryKwh?: number;
}

/**
 * Hard checks that run before any recommendation is produced.
 *
 * The three-phase gate is the one that matters most for reach. The Prosumer
 * Regulations 2026 define an applicant as a three-phase 400V or 11 kV consumer,
 * which is the definitions clause of the notified SRO itself. Most low-income
 * households are single phase, which is precisely the group this product was
 * built for.
 *
 * That is handled as a cost and a warning, not as a refusal. A single-phase
 * household is not permanently excluded; it needs a connection upgrade first.
 * Ending the conversation there would be both wrong and the opposite of the
 * point of the tool.
 *
 * All three Prosumer Regulations checks, the phase gate, the sanctioned-load
 * ceiling and transformer saturation, are conditions of APPLYING to the DISCO.
 * On the independent path there is no application, so none of them is raised.
 * Raising them anyway is what made this tool tell a single-phase household it
 * could not have solar, when in fact it can have solar today and just cannot
 * sell anything back.
 */
export function assessEligibility(
  household: Household,
  kwp: number,
  costs: SolarCosts,
  ctx: EligibilityContext = {},
): EligibilityFinding[] {
  const findings: EligibilityFinding[] = [];
  const path: SolarPath = ctx.path ?? 'grid_tied';
  const gridTied = path === 'grid_tied';

  const agreementDate = agreementDateOf(household);
  // Only a grid-tied agreement can be grandfathered. There is nothing to
  // forfeit on a system that never had an export arrangement.
  const existingIsGridTied = (household.existingSystem?.path ?? 'grid_tied') === 'grid_tied';
  if (agreementDate && existingIsGridTied && agreementDate < NET_BILLING_START) {
    findings.push({
      code: 'GRANDFATHERED_DO_NOT_MODIFY',
      severity: 'blocking',
      message:
        `Your net metering agreement dates from ${agreementDate}, before ` +
        `${NET_BILLING_START}, so you keep the old net metering rate until it expires. That is worth ` +
        'far more than the current export credit. Adding panels counts as a material modification ' +
        'and would forfeit it. Do not expand this system without checking what you would lose first.',
      messageUr:
        `آپ کا نیٹ میٹرنگ معاہدہ ${agreementDate} کا ہے، ${NET_BILLING_START} سے پہلے کا، اس لیے ` +
        'اس کی میعاد ختم ہونے تک آپ کو پرانا نیٹ میٹرنگ ریٹ ملتا رہے گا۔ وہ موجودہ ایکسپورٹ کریڈٹ سے ' +
        'کہیں زیادہ قیمتی ہے۔ پینل بڑھانا معاہدے میں بنیادی تبدیلی شمار ہوتا ہے اور یہ ریٹ ختم کر دے گا۔ ' +
        'پہلے یہ دیکھے بغیر کہ آپ کیا کھو رہے ہیں، اس سسٹم کو نہ بڑھائیں۔',
    });
  }

  if (gridTied) {
    switch (household.connectionPhase) {
      case 'single':
        findings.push({
          code: 'SINGLE_PHASE_CONNECTION',
          severity: 'warning',
          message:
            'The Prosumer Regulations 2026 define an applicant as a three-phase 400V or 11 kV consumer. ' +
            'A single-phase connection has to be upgraded before a grid-tied system can be approved. ' +
            'The upgrade cost below is an unverified placeholder; ask your DISCO for a connection charge ' +
            'estimate before committing to anything.',
          messageUr:
            'پروزیومر ریگولیشنز 2026 درخواست دہندہ کو تھری فیز 400V یا 11 kV صارف کے طور پر بیان کرتے ' +
            'ہیں۔ گرڈ سے منسلک سسٹم کی منظوری سے پہلے سنگل فیز کنکشن کو اپ گریڈ کرانا پڑتا ہے۔ نیچے دی ' +
            'گئی اپ گریڈ کی لاگت ایک غیر تصدیق شدہ عارضی اندازہ ہے؛ کچھ بھی طے کرنے سے پہلے اپنے ڈسکو ' +
            'سے کنکشن چارج کا تخمینہ لے لیں۔',
          impliedCostPkr: PHASE_UPGRADE_COST_PKR,
        });
        break;
      case 'unknown':
        findings.push({
          code: 'PHASE_UNKNOWN',
          severity: 'check_with_disco',
          message:
            'Whether your connection is single or three phase decides whether you can apply at all. ' +
            'It is printed on your bill and on the meter. Check before going further.',
          messageUr:
            'آپ کا کنکشن سنگل فیز ہے یا تھری فیز، اسی سے طے ہوتا ہے کہ آپ درخواست دے بھی سکتے ہیں یا ' +
            'نہیں۔ یہ آپ کے بل پر اور میٹر پر لکھا ہوتا ہے۔ آگے بڑھنے سے پہلے دیکھ لیں۔',
        });
        break;
    }
  }

  if (gridTied && kwp > household.sanctionedLoadKw) {
    findings.push({
      code: 'EXCEEDS_SANCTIONED_LOAD',
      severity: 'blocking',
      message:
        `A ${kwp} kWp system exceeds your sanctioned load of ${household.sanctionedLoadKw} kW. ` +
        'Installed capacity may not exceed sanctioned load. Either size down, or apply to your DISCO ' +
        'for a load extension first.',
      messageUr:
        `${kwp} kWp کا سسٹم آپ کے ${household.sanctionedLoadKw} kW سینکشنڈ لوڈ سے زیادہ ہے۔ لگائی گئی ` +
        'صلاحیت سینکشنڈ لوڈ سے زیادہ نہیں ہو سکتی۔ یا تو سائز کم کریں، یا پہلے اپنے ڈسکو سے لوڈ بڑھوانے ' +
        'کی درخواست کریں۔',
    });
  }

  if (!gridTied && !(ctx.batteryKwh && ctx.batteryKwh > 0)) {
    findings.push({
      code: 'INDEPENDENT_NEEDS_BATTERY',
      severity: 'warning',
      message:
        'Without a battery this system gives you nothing after sunset and nothing during a daytime ' +
        'power cut, because an inverter with no storage and no grid behind it has nothing to hold it ' +
        'up. You would still need your grid connection for the evening, for the night and for every ' +
        'cloudy day. Plan on keeping the meter.',
      messageUr:
        'بیٹری کے بغیر یہ سسٹم آپ کو غروبِ آفتاب کے بعد کچھ نہیں دیتا اور دن میں بجلی جانے پر بھی کچھ ' +
        'نہیں، کیونکہ جس انورٹر کے پیچھے نہ بیٹری ہو نہ گرڈ، اسے سنبھالنے والا کچھ نہیں ہوتا۔ شام، رات ' +
        'اور ہر ابر آلود دن کے لیے آپ کو گرڈ کا کنکشن پھر بھی چاہیے ہوگا۔ میٹر رکھنے کا ہی حساب رکھیں۔',
    });
  }

  if (kwp < costs.minQuotableKwp) {
    findings.push({
      code: 'BELOW_MIN_QUOTABLE',
      severity: 'blocking',
      message: `No reliable pricing exists below ${costs.minQuotableKwp} kWp, so no figure is quoted.`,
      messageUr: `${costs.minQuotableKwp} kWp سے نیچے کوئی قابلِ بھروسا قیمت موجود نہیں، اس لیے کوئی ہندسہ نہیں دیا جا رہا۔`,
    });
  }
  if (kwp > costs.maxQuotableKwp) {
    findings.push({
      code: 'ABOVE_MAX_QUOTABLE',
      severity: 'blocking',
      message: `No reliable pricing exists above ${costs.maxQuotableKwp} kWp, so no figure is quoted.`,
      messageUr: `${costs.maxQuotableKwp} kWp سے اوپر کوئی قابلِ بھروسا قیمت موجود نہیں، اس لیے کوئی ہندسہ نہیں دیا جا رہا۔`,
    });
  }

  if (gridTied) {
    findings.push({
      code: 'TRANSFORMER_SATURATION_UNKNOWN',
      severity: 'check_with_disco',
      message:
        'Your distribution transformer may already be at the distributed generation saturation limit, ' +
        'in which case your application is refused regardless of anything else here. This tool cannot ' +
        'see that. Ask your DISCO before you pay a deposit.',
      messageUr:
        'ہو سکتا ہے آپ کا ڈسٹری بیوشن ٹرانسفارمر پہلے ہی ڈسٹری بیوٹڈ جنریشن کی حد پر ہو، جس صورت میں ' +
        'باقی سب کچھ ٹھیک ہونے کے باوجود آپ کی درخواست مسترد ہو جائے گی۔ یہ ٹول اسے نہیں دیکھ سکتا۔ ' +
        'بیعانہ دینے سے پہلے اپنے ڈسکو سے پوچھ لیں۔',
    });
  }

  return findings;
}

export function isBlocked(findings: readonly EligibilityFinding[]): boolean {
  return findings.some((f) => f.severity === 'blocking');
}

export function extraUpfrontCost(
  findings: readonly EligibilityFinding[],
): readonly [number, number] {
  return findings.reduce<[number, number]>(
    (acc, f) => (f.impliedCostPkr ? [acc[0] + f.impliedCostPkr[0], acc[1] + f.impliedCostPkr[1]] : acc),
    [0, 0],
  );
}
