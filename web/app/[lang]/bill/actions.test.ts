import { describe, expect, it } from 'vitest';

import { getAdvice } from './actions';

/**
 * "Measured" has to mean read off their bill.
 *
 * The results page chips the unit count, and that chip used to say `measured`
 * whether the figure had been read off an uploaded document or typed into the
 * manual form from memory. The decision is made here, from a hidden field the
 * confirm screen carries, and it is made by COMPARING rather than by trusting a
 * flag set at upload time - so that correcting the box downgrades the claim.
 *
 * Driving the real server action rather than the parser, because the field name
 * is the fragile link: the confirm screen writes `documentUnits` and this reads
 * it, and a rename on one side would silently make every document-path reader
 * see "stated" forever.
 */
function form(fields: Record<string, string>): FormData {
  const f = new FormData();
  // Units is the only genuinely required field; everything else is assumed.
  f.set('monthlyUnits', '451');
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

const ask = async (fields: Record<string, string>) => {
  const r = await getAdvice(null, form(fields));
  if (!r.ok) throw new Error(`advice failed: ${JSON.stringify(r)}`);
  return r;
};

describe('a unit count is only "measured" when it was read off the document', () => {
  it('is not, on the manual path, where nothing was read', async () => {
    // No documentUnits field at all: the stepper never emits one.
    const r = await ask({});
    expect(r.request.unitsFromDocument).toBe(false);
  });

  it('is, when the reader found it and nobody touched it', async () => {
    const r = await ask({ documentUnits: '451' });
    expect(r.request.unitsFromDocument).toBe(true);
  });

  it('stops being, the moment the household corrects the figure', async () => {
    /* The reader read 451, the household knows it says 500 and fixes it. The
       corrected number is theirs and is almost certainly the better one - but
       it was not measured by us, and the chip must stop claiming it was. */
    const r = await ask({ documentUnits: '451', monthlyUnits: '500' });
    expect(r.request.unitsFromDocument).toBe(false);
    expect(r.request.monthlyUnits).toBe(500);
  });

  it('is not fooled by a blank or junk hidden field', async () => {
    for (const documentUnits of ['', 'abc', '0']) {
      const r = await ask({ documentUnits });
      expect(r.request.unitsFromDocument, `documentUnits=${documentUnits}`).toBe(false);
    }
  });
});
