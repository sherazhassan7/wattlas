import { describe, expect, it } from 'vitest';

import { bill as en } from './dictionaries/en/bill';
import { bill as ur } from './dictionaries/ur/bill';

/**
 * What the TYPE cannot catch.
 *
 * `ur/bill.ts` is typed from `en/bill.ts`, so a MISSING key is a compile error
 * and needs no test. What compiles perfectly well is an Urdu entry that is
 * still English - a copy-paste that was never translated - and a second copy of
 * a list that has drifted from the first. Both have happened.
 */
const ARABIC = /[؀-ۿ]/;
const LATIN_PROSE = /[A-Za-z]{3,}/;

/** Latin runs that belong in Urdu prose: they are printed on the bill itself. */
const ALLOWED = [
  'UNITS', 'SAN LOAD', 'BILL MONTH', 'METER INFO', 'TARIFF', 'MDI', 'PDF', 'GST',
  'DISCO', 'NEPRA', 'AC', 'LED', 'DC', 'kW', 'kWh', 'kWp', 'Rs', 'units', 'unit',
  'PVOUT', 'Roman Urdu', 'O-PEAK', 'EXPORT', 'UNITS EXPORTED', 'A-1a', 'A-1b',
  'Protected', 'Unprotected', 'protected', 'unprotected', 'AI', 'SYNTHETIC',
];

function stripAllowed(text: string): string {
  let out = text;
  // Longest first, so "UNITS EXPORTED" is removed before "UNITS" can eat half of it.
  for (const token of [...ALLOWED].sort((a, b) => b.length - a.length)) {
    out = out.split(token).join(' ');
  }
  return out;
}

function walk(node: unknown, path: string, visit: (path: string, value: string) => void): void {
  if (typeof node === 'string') return visit(path, node);
  if (Array.isArray(node)) {
    node.forEach((v, i) => walk(v, `${path}[${i}]`, visit));
    return;
  }
  if (node && typeof node === 'object') {
    for (const key of Object.keys(node)) {
      walk((node as Record<string, unknown>)[key], path ? `${path}.${key}` : key, visit);
    }
  }
}

describe('the Urdu bill dictionary is actually Urdu', () => {
  it('has no entry that is only untranslated English', () => {
    const offenders: string[] = [];
    walk(ur, '', (path, value) => {
      if (!value.trim()) return;
      // A key ending in Ur on the Urdu side, or a deliberate empty echo, is
      // covered elsewhere. What matters here is Latin prose with no Urdu at all.
      if (ARABIC.test(value)) return;
      if (!LATIN_PROSE.test(stripAllowed(value))) return;
      offenders.push(`${path}: ${value.slice(0, 70)}`);
    });
    expect(offenders, `untranslated:\n${offenders.join('\n')}`).toEqual([]);
  });

  it('keeps the two copies of the month list identical', () => {
    // The review screen takes a narrower slice of the dictionary than the
    // confirm screen, so the twelve months are written twice per locale. A
    // silent drift between them would show a different month on two screens
    // of the same flow.
    expect(en.upload.months).toEqual(en.summary.months);
    expect(ur.upload.months).toEqual(ur.summary.months);
  });

  it('gives both locales twelve months', () => {
    expect(en.summary.months).toHaveLength(12);
    expect(ur.summary.months).toHaveLength(12);
  });
});
