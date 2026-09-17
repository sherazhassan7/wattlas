import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { RichReply } from './richText';
import type { Figure, Provenance } from './richText';

/**
 * Reported from the live chat, as visible text in Bijli Baba's replies:
 *
 *   "426estimated units"   "Rs 60,000measured"
 *   "Rs 56,306not from your bill"   "29measured units"
 *
 * The provenance label was rendered as a word in its own span directly after
 * the figure. Beside a standalone number in a results table that reads as a
 * chip; inside a sentence it reads as part of the quantity, and no amount of
 * margin fixes it because the reader is parsing prose.
 *
 * The label is a tooltip now. These tests hold that line.
 */

const LABELS: Record<Provenance, string> = {
  measured: 'from your bill',
  derived: 'worked out from the tariff',
  estimated: 'estimate',
  synthetic: 'placeholder figure',
  stated: 'you told us this',
  general: 'not from your bill',
};

/** What a reader actually sees: the markup with every tag taken out. */
const visibleText = (html: string) => html.replace(/<[^>]+>/g, '');

const render = (text: string, figures: Figure[]) =>
  renderToStaticMarkup(<RichReply text={text} figures={figures} labels={LABELS} />);

describe('a chat reply reads as plain sentences', () => {
  // Every reported case in one reply, plus bold, to prove they compose.
  const text =
    'You used 426 units last month. To get to Rs 60,000 you would have to find ' +
    'Rs 56,306, which is about 29 units a day off your **air conditioner**.';
  const figures: Figure[] = [
    { raw: '426', provenance: 'estimated' },
    { raw: '60,000', provenance: 'stated' },
    { raw: '56,306', provenance: 'general' },
    { raw: '29', provenance: 'measured' },
  ];

  it('renders the words the model wrote and nothing else', () => {
    /* The strongest form of the requirement: strip the tags and you get the
       reply back, character for character. No label can have been inserted
       anywhere, next to a number or otherwise. */
    expect(visibleText(render(text, figures))).toBe(text.replace(/\*\*/g, ''));
  });

  it('never lets a label touch a number', () => {
    const visible = visibleText(render(text, figures));
    for (const [prov, label] of Object.entries(LABELS)) {
      expect(visible, `"${label}" (${prov}) reached the reader`).not.toContain(label);
    }
  });

  it('reproduces none of the reported strings', () => {
    const visible = visibleText(render(text, figures));
    for (const bad of [
      '426estimated',
      '60,000measured',
      '56,306not from your bill',
      '29measured',
    ]) {
      expect(visible).not.toContain(bad);
    }
  });

  it('keeps the provenance, as a tooltip on the figure', () => {
    // Removing the words must not remove the information.
    const html = render(text, figures);
    expect(html).toContain('title="estimate"');
    expect(html).toContain('title="you told us this"');
    expect(html).toContain('title="not from your bill"');
    expect(html).toContain('title="from your bill"');
  });

  it('marks each figure with its own class so the underline can differ', () => {
    const html = render(text, figures);
    for (const p of ['estimated', 'stated', 'general', 'measured']) {
      expect(html).toContain(`wb-chatnum--${p}`);
    }
  });

  it('still renders bold, and bold still composes with a chipped figure', () => {
    const html = render('That is **Rs 8,970** this month.', [
      { raw: '8,970', provenance: 'derived' },
    ]);
    expect(html).toContain('<strong>');
    expect(visibleText(html)).toBe('That is Rs 8,970 this month.');
    // The figure inside the bold still carries its tooltip.
    expect(html).toContain('title="worked out from the tariff"');
  });

  it('leaves a reply with no figures completely untouched', () => {
    const plain = 'Run the fan an hour less and see what next month says.';
    expect(visibleText(render(plain, []))).toBe(plain);
  });
});
