import {
  TariffDataError,
  type ConsumerStatus,
  type FixedChargeBasis,
  type Slab,
  type SlabModel,
  type StatusTariff,
  type Tariff,
} from './types';

/**
 * Options that the notified documents do NOT settle. Every one of these must be
 * supplied explicitly by the caller. There are no defaults in this file, so a
 * wrong assumption cannot enter the engine silently.
 */
export interface TariffLoadOptions {
  /**
   * See `SlabModel` in types.ts. Settle from a real unprotected bill above
   * 200 units: divide printed energy charge by printed units. If the quotient
   * equals the band rate, the model is 'repricing'. If it is lower, it is
   * 'telescopic'.
   */
  readonly unprotectedSlabModel: SlabModel;
  readonly lifelineSlabModel: SlabModel;
  /** Protected consumers get "benefit of one previous slab", so telescopic. */
  readonly protectedSlabModel: SlabModel;
  /**
   * `2026-CY.json` names the key `fixedChargePerKwPerMonth`, but
   * `domestic.fixedChargeBasis.residentialNonTou` states the residential basis
   * is flat per consumer per month and NOT scaled by sanctioned load. The key
   * name and the documented basis contradict each other. Passing 'perKw' when
   * the truth is 'perConsumer' triples the fixed charge on a 3 kW connection.
   * Settle by dividing the printed fixed charge on one real bill by the printed
   * sanctioned load.
   */
  readonly fixedChargeBasis: FixedChargeBasis;
}

interface RawSlab {
  minUnits?: number;
  maxUnits?: number | null;
  ratePerUnit?: number;
  fixedChargePerKwPerMonth?: number;
}

function requireNumber(v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new TariffDataError(path, `expected a finite number, received ${JSON.stringify(v)}`);
  }
  return v;
}

function parseSlabs(raw: unknown, path: string): Slab[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new TariffDataError(path, 'expected a non-empty slab array');
  }
  return raw.map((s: RawSlab, i) => {
    const p = `${path}[${i}]`;
    const maxUnits =
      s.maxUnits === null || s.maxUnits === undefined ? null : requireNumber(s.maxUnits, `${p}.maxUnits`);
    return {
      minUnits: requireNumber(s.minUnits, `${p}.minUnits`),
      maxUnits,
      ratePerUnit: requireNumber(s.ratePerUnit, `${p}.ratePerUnit`),
      // Absent fixed charge is a real value (zero), not a missing one, only for
      // lifeline where the SoT states it explicitly. Anywhere else, throw.
      fixedChargePerMonth:
        s.fixedChargePerKwPerMonth === undefined
          ? path.includes('lifeline')
            ? 0
            : requireNumber(undefined, `${p}.fixedChargePerKwPerMonth`)
          : requireNumber(s.fixedChargePerKwPerMonth, `${p}.fixedChargePerKwPerMonth`),
    };
  });
}

/**
 * Ceiling above which a status stops applying.
 * - lifeline: top slab maxUnits (100). Above it the notified schedule does not
 *   say which table applies, so the engine refuses rather than guesses.
 * - protected: `thresholdUnits` (200). Above it the unprotected table applies.
 * - unprotected: none, the top band is open-ended.
 */
function ceilingFor(status: ConsumerStatus, block: Record<string, unknown>, slabs: Slab[]): number | null {
  if (status === 'protected') {
    return requireNumber(block.thresholdUnits, 'domestic.protected.thresholdUnits');
  }
  if (status === 'lifeline') {
    const top = slabs[slabs.length - 1].maxUnits;
    if (top === null) throw new TariffDataError('domestic.lifeline', 'lifeline must have a unit ceiling');
    return top;
  }
  return null;
}

export function loadTariff(json: unknown, options: TariffLoadOptions): Tariff {
  const root = json as Record<string, any>;
  if (!root || typeof root !== 'object') throw new TariffDataError('$', 'not an object');

  const domestic = root.domestic;
  if (!domestic) throw new TariffDataError('domestic', 'missing');

  const models: Record<ConsumerStatus, SlabModel> = {
    lifeline: options.lifelineSlabModel,
    protected: options.protectedSlabModel,
    unprotected: options.unprotectedSlabModel,
  };

  const statuses: ConsumerStatus[] = ['lifeline', 'protected', 'unprotected'];
  const byStatus = {} as Record<ConsumerStatus, StatusTariff>;

  for (const status of statuses) {
    const block = domestic[status];
    if (!block) throw new TariffDataError(`domestic.${status}`, 'missing');
    const slabs = parseSlabs(block.slabs, `domestic.${status}.slabs`);

    // Slabs must be ordered by ceiling so band selection is unambiguous.
    for (let i = 1; i < slabs.length; i++) {
      const prev = slabs[i - 1].maxUnits;
      const cur = slabs[i].maxUnits;
      if (prev !== null && cur !== null && cur <= prev) {
        throw new TariffDataError(
          `domestic.${status}.slabs[${i}].maxUnits`,
          `slabs must ascend by maxUnits; ${cur} follows ${prev}`,
        );
      }
    }

    byStatus[status] = {
      status,
      slabs,
      slabModel: models[status],
      ceilingUnits: ceilingFor(status, block, slabs),
      appliesUpToSanctionedLoadKw:
        typeof block.appliesUpToSanctionedLoadKw === 'number' ? block.appliesUpToSanctionedLoadKw : null,
    };
  }

  // The time-of-use block. Its rates are notified and high-confidence; its peak
  // WINDOWS are not, and are deliberately not carried across - see TouTariff.
  const tou = domestic.timeOfUse;
  if (!tou) throw new TariffDataError('domestic.timeOfUse', 'missing');
  for (const key of ['peakRatePerUnit', 'offPeakRatePerUnit', 'fixedChargePerKwPerMonth'] as const) {
    if (typeof tou[key] !== 'number' || !Number.isFinite(tou[key])) {
      throw new TariffDataError(`domestic.timeOfUse.${key}`, 'must be a finite number');
    }
  }

  return {
    instrument: typeof root.instrument === 'string' ? root.instrument : 'UNKNOWN',
    periodStart: typeof root.periodStart === 'string' ? root.periodStart : 'UNKNOWN',
    currency: 'PKR',
    fixedChargeBasis: options.fixedChargeBasis,
    byStatus,
    timeOfUse: {
      peakRatePerUnit: tou.peakRatePerUnit,
      offPeakRatePerUnit: tou.offPeakRatePerUnit,
      fixedChargePerKwPerMonth: tou.fixedChargePerKwPerMonth,
      // "50% of sanctioned load or MDI, whichever is higher", per the SoT note
      // recorded in `fixedChargeBasis` and confirmed against a real bill.
      demandShareOfSanctionedLoad: 0.5,
    },
  };
}
