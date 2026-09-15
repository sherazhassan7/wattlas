/**
 * Wattlas Bill Assistant - what the user sees when the guard rejects.
 *
 * The rejected reply is DISCARDED, not repaired. Repair is tempting and wrong:
 * editing a reply that already contained an invented figure means trusting the
 * rest of a text we have just proved untrustworthy, and the edit would be done
 * by the same model that wrote it.
 *
 * What goes out instead is built here, directly from the engine output for that
 * turn. It is plainer than a generated reply and it is always true, because
 * every number in it came out of a tool a moment earlier. The form is the
 * floor: whatever happens in the chat, the user is never worse off than if they
 * had used the form.
 */

/**
 * Strip markdown the model emitted anyway.
 *
 * Belt and braces. The system prompt asks for plain prose, and instructions
 * alone will not hold every time: replies were reaching users with literal `**`
 * around words, because the chat bubble has no markdown renderer and never
 * should have one. A renderer would need sanitising, would fight the provenance
 * chip injection - which splices spans into the text by literal token - and the
 * replies should be two or three plain sentences anyway.
 *
 * Applied AFTER the guard, so what was checked is what the guard saw. Removing
 * characters cannot turn a checked figure into an unchecked one: `**Rs 4,400**`
 * and `Rs 4,400` extract to the same number.
 */
export function stripMarkdown(text: string): string {
  return (
    text
      // Bold and italic markers, including the underscore forms.
      .replace(/\*\*([\s\S]+?)\*\*/g, '$1')
      .replace(/__([\s\S]+?)__/g, '$1')
      .replace(/(^|[\s(])\*(\S(?:[^*\n]*?\S)?)\*(?=[\s).,;:!?]|$)/g, '$1$2')
      // Any stragglers left by an unmatched pair.
      .replace(/\*\*/g, '')
      .replace(/__/g, '')
      // Headings, and list bullets at the start of a line. The dash form keeps
      // its line break so a list still reads as one.
      .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
      .replace(/^[ \t]*[-*][ \t]+/gm, '')
      // Three or more blank lines collapse; headings often left a gap behind.
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

const rs = (n: number) =>
  `Rs ${Math.round(n).toLocaleString('en-PK', { maximumFractionDigits: 0 })}`;

interface Rendered {
  readonly text: string;
  /** True when we found something real to say rather than a bare apology. */
  readonly substantive: boolean;
}

type Row = Record<string, unknown>;

const isRow = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);
const numOf = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

function renderCharges(r: Row): string | null {
  const energy = numOf(r.energyChargePkr);
  const fixed = numOf(r.fixedChargePkr);
  const units = numOf(r.units);
  if (energy === null || fixed === null || units === null) return null;
  return (
    `At ${units} units your energy charge is ${rs(energy)} and your fixed charge is ${rs(fixed)}. ` +
    `That is the tariff part only. It does not include GST, duty, surcharges or the TV fee, so it is not ` +
    `your bill total and it cannot be compared with one.`
  );
}

function renderHeadroom(r: Row): string | null {
  const to = numOf(r.unitsToBoundary);
  const cost = numOf(r.costOfCrossingPkr);
  if (to === null) return null;
  const cliff = r.isProtectedCliff === true;
  const daily = numOf(r.dailyBudgetToStayUnder);
  const parts = [
    cliff
      ? `You are ${to} units below the protected threshold. Crossing it moves your whole month onto the higher table.`
      : `You are ${to} units below the next slab boundary.`,
  ];
  if (cost !== null) parts.push(`The unit that crosses it costs ${rs(cost)} on its own.`);
  if (daily !== null) parts.push(`To stay under, keep to about ${Math.floor(daily)} units a day.`);
  return parts.join(' ');
}

function renderActions(rows: unknown): string | null {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const lines: string[] = [];
  for (const row of rows.slice(0, 3)) {
    if (!isRow(row)) continue;
    const saving = numOf(row.monthlySavingPkr);
    const label = typeof row.label === 'string' ? row.label : null;
    if (!label || saving === null) continue;
    lines.push(`- ${label}: about ${rs(saving)} a month.`);
  }
  if (!lines.length) return null;
  return `The things worth doing, largest first:\n${lines.join('\n')}`;
}

function renderVerdict(r: Row): string | null {
  const comparison = isRow(r.comparison) ? r.comparison : null;
  if (!comparison) return null;
  const headline = typeof comparison.headline === 'string' ? comparison.headline : null;
  if (!headline) return null;
  const body = Array.isArray(comparison.body)
    ? comparison.body.filter((b): b is string => typeof b === 'string')
    : [];
  return [headline, ...body].join('\n\n');
}

/**
 * Build a reply out of this turn's tool results.
 *
 * Renderers are keyed by tool name rather than sniffed from shape, because two
 * engine results can share a field name and mean different things.
 */
export function templateFromToolResults(
  results: readonly { name: string; result: unknown }[],
): Rendered {
  const parts: string[] = [];
  /* ONE PARAGRAPH PER THING, not one per tool result.
     A tool can legitimately run several times in a turn - the preflight runs
     computeTariffCharges before the model speaks, and the model then calls it
     again itself, sometimes with a different unit count - and this loop
     rendered a paragraph for each. The reader got the same four sentences
     four times over, which reads exactly like a model stuck in a loop and was
     reported as one. Both guards are kept: the same tool never contributes
     twice, and two different tools that happen to render identical text
     contribute once. */
  const seenTool = new Set<string>();
  const seenText = new Set<string>();

  for (const { name, result } of results) {
    if (!isRow(result) && !Array.isArray(result)) continue;
    if (seenTool.has(name)) continue;
    let piece: string | null = null;
    if (name === 'computeTariffCharges' && isRow(result)) piece = renderCharges(result);
    else if (name === 'slabHeadroom' && isRow(result)) piece = renderHeadroom(result);
    else if (name === 'rankedActions') piece = renderActions(result);
    else if (name === 'adviseSolarBothPaths' && isRow(result)) piece = renderVerdict(result);
    if (!piece || seenText.has(piece)) continue;
    seenTool.add(name);
    seenText.add(piece);
    parts.push(piece);
  }

  if (parts.length === 0) {
    return {
      substantive: false,
      text:
        'I could not put that answer together in a form I can stand behind, so I am not going to guess. ' +
        'The form on the bill page will give you the same numbers laid out properly, with a label on each one ' +
        'saying where it came from.',
      };
  }

  return {
    substantive: true,
    text:
      parts.join('\n\n') +
      '\n\nThat is straight from the calculation rather than in my own words, because the wording I had ' +
      'did not hold up. The form on the bill page shows all of it with a source label on every figure.',
  };
}

/** Shown when the rate limit, the spend cap or the turn cap trips. */
export const FORM_FALLBACK =
  'I cannot answer any more questions right now. Everything the chat does, the form on the bill page does too, ' +
  'and it does it without waiting on anything: enter your units and your sanctioned load and it will show you ' +
  'where you stand, what a slab boundary would cost you, and whether solar is worth it.';

export const TURN_CAP_MESSAGE =
  'We have covered a lot in this conversation. Start a fresh one if you have a new question, or use the form on ' +
  'the bill page, which lays all of it out at once with a source label on every figure.';

export const NO_PROVIDER_MESSAGE =
  'The chat is not switched on at the moment. The form on the bill page does everything the chat does, and it ' +
  'works entirely on this machine with no waiting.';
