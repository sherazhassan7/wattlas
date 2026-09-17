'use client';

import type { ReactNode } from 'react';

/**
 * A reply, with its bold and its line breaks, and a chip on every figure.
 *
 * WHY THIS IS NOT A MARKDOWN LIBRARY. The chips are spliced in by matching
 * literal number tokens against the text, and the old implementation did that
 * with one `String.split` over the whole reply. A markdown parser turns that
 * same reply into a tree, so there is no single string left to split — which is
 * exactly why the code used to STRIP markdown rather than render it, and why
 * the model was told never to emit any.
 *
 * The fix is ordering: parse the small amount of markup we actually want first,
 * then run the chip pass over each text leaf independently. A number cannot
 * straddle a `**`, so nothing is lost by chipping per leaf, and every leaf gets
 * the same treatment the whole string used to.
 *
 * PROVENANCE IS A TOOLTIP HERE, not a word. See `chipText`.
 *
 * WHAT IT SUPPORTS, and nothing more: `**bold**` and line breaks. No links (a
 * reply has no business linking anywhere), no headings, no tables, no code
 * fences, no raw HTML anywhere — the output is React elements built from
 * matched text, never `dangerouslySetInnerHTML`, so there is nothing to
 * sanitise and no injection surface at all.
 */

export type Provenance =
  | 'measured'
  | 'derived'
  | 'estimated'
  | 'synthetic'
  | 'stated'
  | 'general';

export interface Figure {
  readonly raw: string;
  readonly provenance: Provenance;
}

/** Split one run of plain text into segments, chipping the figures inside it. */
function chipText(
  text: string,
  byRaw: Map<string, Provenance>,
  labels: Record<Provenance, string>,
  keyPrefix: string,
): ReactNode[] {
  if (byRaw.size === 0 || text === '') return [text];

  // Longest first, so "8,970.10" is chipped before the "8" inside it can be.
  const tokens = Array.from(byRaw.keys()).sort((a, b) => b.length - a.length);
  const escaped = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const parts = text.split(new RegExp(`(${escaped.join('|')})`, 'g'));

  return parts.map((part, i) => {
    const prov = i % 2 === 1 ? byRaw.get(part) : undefined;
    if (!prov) return <span key={`${keyPrefix}t${i}`}>{part}</span>;
    /* THE LABEL IS THE TOOLTIP, NOT TEXT BESIDE THE NUMBER.

       It used to render as a word in its own span after the figure. In a
       results table that reads as a chip in a column; in a sentence it reads
       as part of the number - "426estimated units", "Rs 60,000measured" - and
       no amount of margin fixes it, because the reader is parsing a sentence
       and the sentence now has a word glued into the middle of a quantity.

       So in prose the provenance becomes a dotted underline and a title. The
       information survives for anyone who wants it and the sentence reads as a
       sentence. `aria-label` is deliberately absent: a screen reader would
       announce the label inline, which is the exact failure this removes. */
    return (
      <span
        className={`wb-chatnum wb-chatnum--${prov}`}
        title={labels[prov]}
        key={`${keyPrefix}n${i}`}
      >
        {part}
      </span>
    );
  });
}

/**
 * Split on `**bold**`, keeping everything else verbatim.
 *
 * A hand-rolled pass rather than a dependency: this is the entire grammar, an
 * unmatched `**` must survive as literal text rather than eating the rest of
 * the reply, and a parser generous enough to handle real markdown would also
 * handle constructs this page cannot render.
 */
function splitBold(line: string): { text: string; bold: boolean }[] {
  const out: { text: string; bold: boolean }[] = [];
  const re = /\*\*([^*]+(?:\*(?!\*)[^*]*)*)\*\*/g;
  let at = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    if (m.index > at) out.push({ text: line.slice(at, m.index), bold: false });
    out.push({ text: m[1]!, bold: true });
    at = m.index + m[0].length;
  }
  if (at < line.length) out.push({ text: line.slice(at), bold: false });
  return out.length ? out : [{ text: line, bold: false }];
}

export function RichReply({
  text,
  figures,
  labels,
}: {
  text: string;
  figures: readonly Figure[];
  labels: Record<Provenance, string>;
}) {
  // First provenance wins for a repeated token, as before: position is not
  // carried across the wire, only the raw string.
  const byRaw = new Map<string, Provenance>();
  for (const f of figures) if (!byRaw.has(f.raw)) byRaw.set(f.raw, f.provenance);

  /* Line breaks are structural. The bubble no longer sets `white-space:
     pre-wrap` — a renderer emitting real elements alongside preserved
     whitespace double-spaces everything — so the breaks are elements now. */
  const lines = text.split('\n');

  return (
    <>
      {lines.map((line, li) => (
        <span key={`l${li}`}>
          {li > 0 && <br />}
          {splitBold(line).map((seg, si) => {
            const nodes = chipText(seg.text, byRaw, labels, `l${li}s${si}`);
            return seg.bold ? (
              <strong key={`b${si}`}>{nodes}</strong>
            ) : (
              <span key={`p${si}`}>{nodes}</span>
            );
          })}
        </span>
      ))}
    </>
  );
}
