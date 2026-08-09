/**
 * Reading the TARIFF code off a domestic bill.
 *
 * WHY THIS IS CODE AND NOT A PROMPT. The extractor was asked to report the
 * connection phase and whether the meter was time-of-use, and it guessed both.
 * On a sharp, fully legible LESCO bill reading `A-1b(03)T` it returned single
 * phase and ordinary metering. Both were wrong, and both are printed - not
 * inferable from layout, not a judgement call, just a code that has to be
 * decoded.
 *
 * So the model now returns the code as a raw string and this file decides what
 * it means. A model asked to infer will always sometimes infer wrongly; a model
 * asked to transcribe five characters will not.
 *
 * THE GRAMMAR: `A-1x(0n)[T]`
 *
 *   A-1a      ordinary metering
 *   A-1b      time of use
 *   (01)      single phase
 *   (03)      three phase
 *   trailing T   time of use, confirming A-1b
 *
 * Verified across every bill in the sample, on both LESCO and MEPCO:
 * `A-1a(01)` bills all carry SAN LOAD 2 and one meter row; `A-1b(03)T` bills
 * carry SAN LOAD 5 and two meter rows.
 */

export type ConnectionPhase = 'single' | 'three' | 'unknown';
export type MeterType = 'standard' | 'tou';

export interface TariffCodeReading {
  /** As printed, trimmed and upper-cased. Null when nothing usable was read. */
  readonly code: string | null;
  readonly connectionPhase: ConnectionPhase;
  /** Null when the code did not say. Never guessed from anything else. */
  readonly meterType: MeterType | null;
  /**
   * True when the letter and the trailing T disagree - `A-1a(03)T`, say.
   * Surfaced rather than resolved: a bill that contradicts itself is a bill
   * somebody should look at, not one to pick a winner for.
   */
  readonly internallyInconsistent: boolean;
}

const UNREADABLE: TariffCodeReading = {
  code: null,
  connectionPhase: 'unknown',
  meterType: null,
  internallyInconsistent: false,
};

/**
 * Decode the code. Anything it does not recognise comes back unknown.
 *
 * Note what this never does: fall back to a default, infer phase from the
 * sanctioned load, or infer the meter type from the number of meter rows. Those
 * correlations hold across the sample and are still the wrong thing to lean on,
 * because when they break the answer is silently wrong rather than absent. The
 * register count is used as a CROSS-CHECK in `reconcile` below, which surfaces
 * a disagreement instead of resolving it.
 */
export function parseTariffCode(raw: string | null | undefined): TariffCodeReading {
  if (typeof raw !== 'string') return UNREADABLE;
  const code = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!code) return UNREADABLE;

  // Tolerant of the separators real bills use: A-1b(03)T, A1B(03)T, A-1B-03-T.
  const m = code.match(/^A-?1([AB])[^0-9]{0,2}(\d{2})[^A-Z0-9]{0,2}(T?)$/);
  if (!m) return { ...UNREADABLE, code };

  const [, letter, digits, trailingT] = m;

  const connectionPhase: ConnectionPhase =
    digits === '01' ? 'single' : digits === '03' ? 'three' : 'unknown';

  const letterSaysTou = letter === 'B';
  const suffixSaysTou = trailingT === 'T';
  const meterType: MeterType = letterSaysTou || suffixSaysTou ? 'tou' : 'standard';

  return {
    code,
    connectionPhase,
    meterType,
    // A trailing T on an A-1a code, or a B code without one. The T is described
    // as confirming the letter, so the two carrying different stories means one
    // of them was misread.
    internallyInconsistent: letterSaysTou !== suffixSaysTou,
  };
}

/* -------------------------------------------------------------------------- */
/* Cross-check against the meter block                                         */
/* -------------------------------------------------------------------------- */

export interface Reconciliation {
  readonly connectionPhase: ConnectionPhase;
  readonly meterType: MeterType | null;
  /**
   * Plain sentences for the confirmation screen. Empty when everything agrees.
   * These are questions for the household, not errors: only they can see the
   * paper.
   */
  readonly conflicts: readonly string[];
  /** True when the user must decide before anything is computed. */
  readonly needsUser: boolean;
}

/**
 * Put the tariff code beside the meter block and say whether they agree.
 *
 * One register is ordinary metering; two is time of use, off-peak first. That
 * is a strong signal, but it is not the printed code, so a disagreement is
 * reported rather than silently resolved in either direction. Silently trusting
 * the code would keep a misread `(01)` on a three-phase connection; silently
 * trusting the register count would override a bill that plainly says otherwise.
 */
export function reconcile(
  reading: TariffCodeReading,
  registerCount: number,
): Reconciliation {
  const conflicts: string[] = [];
  const fromRegisters: MeterType | null =
    registerCount >= 2 ? 'tou' : registerCount === 1 ? 'standard' : null;

  if (reading.code === null) {
    conflicts.push(
      'We could not read the TARIFF code on your bill. It looks like A-1a(01) or A-1b(03)T and sits near ' +
        'the top. Please tell us your connection type below.',
    );
  } else if (reading.connectionPhase === 'unknown') {
    conflicts.push(
      `The TARIFF code read as ${reading.code}, which does not carry a phase we recognise. ` +
        'Please choose your connection type below.',
    );
  }

  if (reading.internallyInconsistent && reading.code) {
    conflicts.push(
      `The TARIFF code ${reading.code} disagrees with itself about the meter type. Please confirm whether ` +
        'your bill shows separate peak and off-peak rows.',
    );
  }

  if (reading.meterType !== null && fromRegisters !== null && reading.meterType !== fromRegisters) {
    conflicts.push(
      reading.meterType === 'tou'
        ? `The TARIFF code ${reading.code} says a time-of-use meter, but we found only one meter row. ` +
          'One of the two was misread. Please confirm.'
        : `The TARIFF code ${reading.code} says an ordinary meter, but we found two meter rows, which ` +
          'usually means peak and off-peak. Please confirm.',
    );
  }

  return {
    connectionPhase: reading.connectionPhase,
    meterType: reading.meterType ?? fromRegisters,
    conflicts,
    needsUser: conflicts.length > 0,
  };
}

/* -------------------------------------------------------------------------- */
/* Meter registers                                                             */
/* -------------------------------------------------------------------------- */

export interface MeterRegister {
  readonly units: number;
  readonly reading?: { readonly previous: number; readonly present: number };
}

export interface RegisterSplit {
  readonly totalUnits: number;
  /** Null on an ordinary meter, where the question does not arise. */
  readonly offPeakUnits: number | null;
  readonly peakUnits: number | null;
}

/**
 * Turn the meter rows into the figures the engine needs.
 *
 * THE BUG THIS FIXES. The extractor took the first row as the month's total.
 * On the ground-truth bill that reported 338 units when the household actually
 * used 338 + 113 = 451. Every figure downstream - the slab position, the
 * appliance coverage check, the solar sizing - was then computed for a
 * household a quarter smaller than the real one.
 *
 * Order matters and is not sorted here: new-format bills print off-peak first
 * and do not label the rows, and old-format bills of the same connection label
 * them `O-PEAK` then `PEAK` in that order. Sorting by size would usually give
 * the same answer and would silently invert for a household that runs mostly in
 * the evening - exactly the household for whom the split matters most.
 */
export function splitRegisters(
  registers: readonly MeterRegister[],
  meterType: MeterType | null,
): RegisterSplit {
  const totalUnits = registers.reduce((s, r) => s + r.units, 0);
  if (meterType !== 'tou' || registers.length < 2) {
    return { totalUnits, offPeakUnits: null, peakUnits: null };
  }
  return {
    totalUnits,
    offPeakUnits: registers[0].units,
    // Everything after the first, so a three-register bill does not silently
    // drop a row from the peak side.
    peakUnits: registers.slice(1).reduce((s, r) => s + r.units, 0),
  };
}

/* -------------------------------------------------------------------------- */
/* DISCO to city                                                               */
/* -------------------------------------------------------------------------- */

/**
 * The DISCO's default city.
 *
 * A PRE-SELECTION, NOT AN ANSWER. Several of these cover more than one city on
 * the dropdown - MEPCO covers Bahawalpur, GEPCO covers Sialkot, IESCO covers
 * Rawalpindi, PESCO covers Abbottabad - so this only saves the household some
 * scrolling. Their choice is the authority.
 *
 * It exists because the extractor read LAHORE ELECTRIC SUPPLY COMPANY off the
 * header and returned Abbottabad, which is PESCO territory 400 km away. City
 * drives the solar resource, so that is not cosmetic.
 *
 * Note what is NOT read: the address, the sub-division and the division. A
 * locality field is coarser than an address and still narrows a household down,
 * and none of it is needed. The DISCO is a company name, not a person.
 */
const DISCO_CITY: Record<string, string> = {
  LESCO: 'Lahore',
  GEPCO: 'Gujranwala',
  FESCO: 'Faisalabad',
  IESCO: 'Islamabad',
  MEPCO: 'Multan',
  PESCO: 'Peshawar',
  QESCO: 'Quetta',
  HESCO: 'Hyderabad',
  SEPCO: 'Sukkur',
  KE: 'Karachi',
  TESCO: 'Peshawar',
};

/** Long-form company names as printed in bill headers. */
const DISCO_ALIASES: [RegExp, string][] = [
  [/LAHORE\s+ELECTRIC/i, 'LESCO'],
  [/GUJRANWALA\s+ELECTRIC/i, 'GEPCO'],
  [/FAISALABAD\s+ELECTRIC/i, 'FESCO'],
  [/ISLAMABAD\s+ELECTRIC/i, 'IESCO'],
  [/MULTAN\s+ELECTRIC/i, 'MEPCO'],
  [/PESHAWAR\s+ELECTRIC/i, 'PESCO'],
  [/QUETTA\s+ELECTRIC/i, 'QESCO'],
  [/HYDERABAD\s+ELECTRIC/i, 'HESCO'],
  [/SUKKUR\s+ELECTRIC/i, 'SEPCO'],
  [/TRIBAL\s+ELECTRIC/i, 'TESCO'],
  [/K[-\s]?ELECTRIC|KARACHI\s+ELECTRIC/i, 'KE'],
];

export function normaliseDisco(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const text = raw.trim();
  for (const [re, code] of DISCO_ALIASES) if (re.test(text)) return code;
  const short = text.toUpperCase().replace(/[^A-Z]/g, '');
  if (short === 'KELECTRIC' || short === 'KE') return 'KE';
  for (const code of Object.keys(DISCO_CITY)) if (short.includes(code)) return code;
  return null;
}

/**
 * The city to pre-select, or null to leave the dropdown empty.
 *
 * Null is a real answer here: an unselected dropdown that the household must
 * fill is honest, and better than defaulting to Lahore and being quietly wrong
 * for everyone outside Punjab.
 */
export function defaultCityFor(disco: string | null | undefined): string | null {
  const code = normaliseDisco(disco);
  return code ? DISCO_CITY[code] ?? null : null;
}
