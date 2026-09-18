/**
 * Form inputs to shared context.
 *
 * Deliberately takes the REQUEST, not the result. The inputs are what travels
 * between pages: they are small, and re-running the engine on the other side
 * guarantees the two pages can never disagree. Carrying the result would let a
 * figure computed before a data-file change sit next to a live one computed
 * after it, and there would be nothing on screen to say which was which.
 */

import type { HouseholdContext } from '@/lib/chat/context';

import type { AdviceRequest } from './actions';

export function contextFromRequest(
  req: AdviceRequest,
  source: HouseholdContext['source'] = 'form',
): HouseholdContext {
  return {
    source,
    capturedAt: new Date().toISOString(),
    // Carried, not recomputed: the form already knows which fields it filled in
    // on the household's behalf, and the chat must not present those as theirs.
    assumed: req.assumed,
    household: {
      city: req.city,
      monthlyUnits: req.monthlyUnits,
      status: req.status,
      sanctionedLoadKw: req.sanctionedLoadKw,
      occupancy: req.occupancy,
      connectionPhase: req.connectionPhase,
      meterType: req.meterType,
      ...(req.offPeakUnits !== null ? { offPeakUnits: req.offPeakUnits } : {}),
      ...(req.peakUnits !== null ? { peakUnits: req.peakUnits } : {}),
      ...(req.mdiKw !== null ? { mdiKw: req.mdiKw } : {}),
      ...(req.existingSystem ? { existingSystem: req.existingSystem } : {}),
    },
    billMonth: req.billMonth,
    billAmountPkr: req.billAmountPkr,
    inventory: req.inventory,
    // Carried across so the assistant counts the same appliances the page did.
    ...(req.customAppliances?.length ? { customAppliances: req.customAppliances } : {}),
    hasTouMeter: req.hasTouMeter,
    daysElapsed: req.daysElapsed,
    daysInCycle: req.daysInCycle,
  };
}
