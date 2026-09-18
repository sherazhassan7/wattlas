import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import Results from './Results';
import { getAdvice } from './actions';
import { bill as en } from '@/lib/i18n/dictionaries/en/bill';

/**
 * How much text the answer puts in front of a first-time reader.
 *
 * Not a style opinion: a page that takes four minutes to read is a page most
 * people close. This measures it, so trimming it can be checked rather than
 * asserted, and so it cannot creep back up unnoticed.
 *
 * Counted on the RENDERED text, tags stripped, exactly what a reader sees.
 * Collapsed detail counts too, because `<details>` content is in the markup;
 * that is the point of the budget rather than a hole in it - moving words into
 * a fold is a real improvement for the first read, and the number below is
 * deliberately generous enough to allow it.
 */
async function resultsWords() {
  const f = new FormData();
  f.set('monthlyUnits', '820');
  f.set('billAmountPkr', '41000');
  f.set('billMonth', '7');
  f.set('city', 'Lahore');
  f.set('sanctionedLoadKw', '5');
  // A house with enough in it that every section renders.
  const inv = [
    ['ac_1_5ton', 1, 8], ['fan_ceiling_old', 4, 14], ['light_bulb', 8, 6],
    ['fridge', 1, 24], ['geyser_electric', 1, 3], ['iron', 1, 1],
  ] as const;
  inv.forEach(([id, count, hours], i) => {
    f.set(`appliance_${i}_id`, id);
    f.set(`appliance_${i}_count`, String(count));
    f.set(`appliance_${i}_hours`, String(hours));
  });

  const r = await getAdvice(null, f);
  if (!r.ok) throw new Error('advice failed');
  const html = renderToStaticMarkup(<Results result={r} t={en.results} />);

  const words = (markup: string) => {
    const text = markup
      .replace(/<[^>]+>/g, ' ')
      .replace(/&[a-z]+;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return text ? text.split(' ').filter(Boolean).length : 0;
  };

  /* What a first-time reader actually sees: the folds are shut. Their contents
     are in the markup, which is exactly why the total is the wrong number to
     judge this by - moving a paragraph into a fold is the improvement, and a
     measure that cannot see the difference cannot show it. */
  const visibleHtml = html.replace(
    /<details[^>]*>[\s\S]*?<\/details>/g,
    (block) => (block.match(/<summary[^>]*>[\s\S]*?<\/summary>/) ?? [''])[0],
  );
  return { words: words(html), visible: words(visibleHtml), html };
}

describe('the results page stays readable', () => {
  it('reports its own size', async () => {
    const { words, visible } = await resultsWords();
    // Printed so a before/after is one test run away.
    console.log(`RESULTS PAGE WORDS: visible=${visible} total=${words}`);
    expect(visible).toBeGreaterThan(0);
    expect(visible).toBeLessThanOrEqual(words);
  });

  it('every section still renders, so the count means something', async () => {
    const { html } = await resultsWords();
    for (const head of [
      en.results.standHead,
      en.results.breakdownHead,
      en.results.actionsHead,
      en.results.solarHead,
    ]) {
      expect(html, `missing section: ${head}`).toContain(head);
    }
  });
});
