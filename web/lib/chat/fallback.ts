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
 * Remove the markup the bubble cannot draw, and keep the one kind it can.
 *
 * This used to strip markdown wholesale, because the bubble had no renderer and
 * literal `**` was reaching readers. It has one now - see
 * app/[lang]/bill/chat/richText.tsx - and that renderer handles exactly two
 * things: `**bold**` and line breaks. So bold survives, and everything the
 * renderer would pass through as literal characters is taken out here instead:
 * headings, bullets, the underscore and single-asterisk emphasis forms.
 *
 * Keeping the allowed set this small is the point. A bubble that renders
 * headings and tables is a bubble that has to be sanitised, and the answer
 * should be three sentences anyway.
 *
 * Applied AFTER the guard, so what was checked is what the guard saw. Removing
 * characters cannot turn a checked figure into an unchecked one: `**Rs 4,400**`
 * and `Rs 4,400` extract to the same number - and now that bold survives, the
 * figure inside it is untouched either way.
 */
export function tidyMarkup(text: string): string {
  /* Bold is lifted out before anything else runs.
     The italic rule below matches a single asterisk with text either side, and
     `**Rs 8,970**` satisfies it - it would strip one asterisk off each end and
     turn the one construct we keep into the one we remove. A lookbehind would
     also fix that, at the cost of a regex feature not every browser this site
     supports has had for long. Lifting the spans out needs no such bet. */
  const bold: string[] = [];
  const held = text.replace(/\*\*([^*]+(?:\*(?!\*)[^*]*)*)\*\*/g, (m) => {
    bold.push(m);
    return `\u0000${bold.length - 1}\u0000`;
  });

  return (
    held
      // Emphasis forms the renderer does not know.
      .replace(/__([\s\S]+?)__/g, '$1')
      .replace(/(^|[\s(])\*(\S(?:[^*\n]*?\S)?)\*(?=[\s).,;:!?]|$)/g, '$1$2')
      .replace(/__/g, '')
      /* DASHES USED AS PUNCTUATION.
         The prompt asks for none and the model mostly obliges, but "an inverter
         model—that saves about Rs 18,361" still gets through, and a rule that
         holds most of the time is a tendency rather than a rule. A comma sits
         grammatically wherever an em dash does, so the swap is safe to make
         without reading the sentence. The spaced hyphen form goes the same way.
         Line-leading hyphens are NOT touched here; they are handled below as
         list bullets. */
      .replace(/\s*[—–]\s*/g, ', ')
      /* Letters either side, never digits. "6 - 12 months" and
         "Rs 120,000 - Rs 220,000" are ranges, and turning those into commas
         would change what the figure says. */
      .replace(/([a-zA-Z,.]) - ([a-zA-Z])/g, '$1, $2')
      // Headings, and list bullets at the start of a line. The dash form keeps
      // its line break so a list still reads as one.
      .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
      .replace(/^[ \t]*[-*][ \t]+/gm, '')
      // Three or more blank lines collapse; headings often left a gap behind.
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      // And put it back. The placeholder uses NUL, which cannot survive a
      // round trip through the provider's JSON and so cannot be forged by the
      // model to smuggle a span of its own past this function.
      .replace(/\u0000(\d+)\u0000/g, (_m, i: string) => bold[Number(i)] ?? '')
  );
}


/**
 * Every sentence this file can emit, in both languages.
 *
 * WHY A TABLE AND NOT TWO SETS OF RENDERERS. These are the words a household
 * sees when the model's own wording did not survive the guard - the last thing
 * standing between them and no answer at all. Duplicating four renderers to
 * translate them would mean the arithmetic could drift between languages, and
 * an Urdu household being told a different number than an English one is a far
 * worse failure than an awkward sentence.
 *
 * So the logic is written once and only the strings fork. `{slots}` rather than
 * concatenation, because Urdu does not put the pieces in the same order.
 */
type Lang = 'en' | 'ur';

interface FallbackCopy {
  readonly charges: string;
  readonly cliff: string;
  readonly boundary: string;
  readonly crossCost: string;
  readonly dailyBudget: string;
  readonly actionsHead: string;
  readonly actionLine: string;
  readonly straightFromCalc: string;
  readonly noAnswer: string;
  readonly formFallback: string;
  readonly turnCap: string;
  readonly noProvider: string;
  readonly planGap: string;
  readonly planSaves: string;
  readonly planCost: string;
  readonly planPayback: string;
  readonly planTotal: string;
  readonly planTotalShort: string;
}

const COPY: Record<Lang, FallbackCopy> = {
  en: {
    charges:
      'At {units} units your energy charge is {energy} and your fixed charge is {fixed}. That is the tariff part, before GST and the other levies.',
    cliff:
      'You are {to} units below the protected threshold. Crossing it moves your whole month onto the higher table.',
    boundary: 'You are {to} units below the next slab boundary.',
    crossCost: 'The unit that crosses it costs {cost} on its own.',
    dailyBudget: 'To stay under, keep to about {daily} units a day.',
    actionsHead: 'The things worth doing, largest first:',
    actionLine: '- {label}: about {saving} a month.',
    straightFromCalc: 'Those come straight from the calculator.',
    noAnswer:
      'I could not put that answer together in a form I can stand behind, so I am not going to guess. The form on the bill page will give you the same numbers laid out properly, with a label on each one saying where it came from.',
    formFallback:
      'I cannot answer any more questions right now. Everything the chat does, the form on the bill page does too, and it does it without waiting on anything: enter your units and your sanctioned load and it will show you where you stand, what a slab boundary would cost you, and whether solar is worth it.',
    turnCap:
      'We have covered a lot in this conversation. Start a fresh one if you have a new question, or use the form on the bill page, which lays all of it out at once with a source label on every figure.',
    noProvider:
      'The chat is not switched on at the moment. The form on the bill page does everything the chat does, and it works entirely on this machine with no waiting.',
    planGap: 'You need to find about {gap} a month. Here is how.',
    planSaves: 'Saves about {amount}.',
    planCost: 'Costs {low} to {high}.',
    planPayback: 'Pays back in {from} to {to} months.',
    /* Two numbers, both named. "Total saving" was read as the new bill: they
       are different quantities and only one of them is what somebody wants to
       know. Whether the target is reached is said plainly rather than left to
       be worked out from the two figures. */
    planTotal:
      'That cuts about {total} off, bringing your bill to about {lands}. That reaches your {target} target.',
    planTotalShort:
      'That cuts about {total} off, bringing your bill to about {lands}. That does not quite reach {target}, but it is a long way down.',
  },
  ur: {
    charges:
      '{units} units پر آپ کا انرجی چارج {energy} اور فکسڈ چارج {fixed} بنتا ہے۔ یہ ٹیرف کا حصہ ہے، GST اور باقی لیویز سے پہلے۔',
    cliff:
      'آپ پروٹیکٹڈ حد سے {to} units نیچے ہیں۔ یہ حد پار ہوتے ہی پورا مہینہ اوپر والے ریٹ پر چلا جاتا ہے۔',
    boundary: 'آپ اگلے سلیب سے {to} units نیچے ہیں۔',
    crossCost: 'جو ایک یونٹ یہ حد پار کراتا ہے، اکیلا وہی {cost} کا پڑتا ہے۔',
    dailyBudget: 'نیچے رہنے کے لیے روزانہ تقریباً {daily} units پر رہیں۔',
    actionsHead: 'جو کرنے کے قابل ہے، سب سے بڑے سے شروع:',
    actionLine: '- {label}: مہینے کے تقریباً {saving}۔',
    straightFromCalc: 'یہ سیدھا کیلکولیٹر سے آئے ہیں۔',
    noAnswer:
      'میں یہ جواب اس طرح نہیں بنا سکا کہ اس پر قائم رہ سکوں، اس لیے اندازہ نہیں لگاؤں گا۔ بل والے صفحے کا فارم آپ کو وہی اعداد ترتیب سے دے گا، اور ہر ایک کے ساتھ لکھا ہوگا کہ وہ کہاں سے آیا۔',
    formFallback:
      'ابھی میں اور سوالوں کے جواب نہیں دے سکتا۔ چیٹ جو کچھ کرتی ہے، بل والے صفحے کا فارم بھی وہی کرتا ہے اور بغیر کسی انتظار کے: اپنے units اور سینکشنڈ لوڈ لکھیں اور وہ بتا دے گا کہ آپ کہاں کھڑے ہیں، سلیب کی حد پار کرنا کتنے کا پڑے گا، اور سولر فائدے کا ہے یا نہیں۔',
    turnCap:
      'اس گفتگو میں ہم نے کافی کچھ دیکھ لیا۔ نیا سوال ہو تو نئی گفتگو شروع کریں، یا بل والے صفحے کا فارم استعمال کریں جو یہ سب ایک ساتھ دکھا دیتا ہے اور ہر عدد کے ساتھ اس کا ماخذ لکھا ہوتا ہے۔',
    noProvider:
      'چیٹ اس وقت بند ہے۔ بل والے صفحے کا فارم وہ سب کچھ کرتا ہے جو چیٹ کرتی ہے، اور وہ پوری طرح اسی مشین پر چلتا ہے، بغیر کسی انتظار کے۔',
    planGap: 'آپ کو مہینے میں تقریباً {gap} بچانے ہیں۔ یوں کریں۔',
    planSaves: 'تقریباً {amount} بچت۔',
    planCost: 'لاگت {low} سے {high}۔',
    planPayback: '{from} سے {to} مہینوں میں لاگت پوری۔',
    planTotal:
      'اس سے بل تقریباً {total} کم ہو جاتا ہے، یعنی آپ کا بل تقریباً {lands} رہ جائے گا۔ یہ آپ کے {target} کے ہدف تک پہنچ جاتا ہے۔',
    planTotalShort:
      'اس سے بل تقریباً {total} کم ہو جاتا ہے، یعنی آپ کا بل تقریباً {lands} رہ جائے گا۔ {target} تک تو نہیں پہنچتا، لیکن کافی نیچے آ جاتا ہے۔',
  },
};

/** Fill `{slots}`. Anything unfilled is a bug in the table, not in a caller. */
function fill(template: string, values: Record<string, string | number>): string {
  let out = template;
  for (const key in values) out = out.split(`{${key}}`).join(String(values[key]));
  return out;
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

function renderCharges(r: Row, c: FallbackCopy): string | null {
  const energy = numOf(r.energyChargePkr);
  const fixed = numOf(r.fixedChargePkr);
  const units = numOf(r.units);
  if (energy === null || fixed === null || units === null) return null;
  return fill(c.charges, { units, energy: rs(energy), fixed: rs(fixed) });
}

function renderHeadroom(r: Row, c: FallbackCopy): string | null {
  const to = numOf(r.unitsToBoundary);
  const cost = numOf(r.costOfCrossingPkr);
  if (to === null) return null;
  const cliff = r.isProtectedCliff === true;
  const daily = numOf(r.dailyBudgetToStayUnder);
  const parts = [fill(cliff ? c.cliff : c.boundary, { to })];
  if (cost !== null) parts.push(fill(c.crossCost, { cost: rs(cost) }));
  if (daily !== null) parts.push(fill(c.dailyBudget, { daily: Math.floor(daily) }));
  return parts.join(' ');
}

function renderActions(rows: unknown, c: FallbackCopy, lang: Lang): string | null {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const lines: string[] = [];
  for (const row of rows.slice(0, 3)) {
    if (!isRow(row)) continue;
    const saving = numOf(row.monthlySavingPkr);
    /* The engine carries an Urdu twin for its own action labels - see
       `labelUr` on the ranked-action rows - so an Urdu reader gets the whole
       line in Urdu rather than an Urdu sentence about an English appliance. */
    const urdu = typeof row.labelUr === 'string' ? row.labelUr : null;
    const en = typeof row.label === 'string' ? row.label : null;
    const label = (lang === 'ur' ? urdu : null) ?? en;
    if (!label || saving === null) continue;
    lines.push(fill(c.actionLine, { label, saving: rs(saving) }));
  }
  if (!lines.length) return null;
  return `${c.actionsHead}\n${lines.join('\n')}`;
}

function renderVerdict(r: Row, lang: Lang): string | null {
  const comparison = isRow(r.comparison) ? r.comparison : null;
  if (!comparison) return null;
  /* `headlineUr` and `bodyUr` are the engine's own Urdu, written beside the
     English at the point the verdict is decided. Falling back to the English
     is deliberate: a missing twin should read oddly, not vanish. */
  const key = lang === 'ur' ? 'headlineUr' : 'headline';
  const headline =
    (typeof comparison[key] === 'string' ? (comparison[key] as string) : null) ??
    (typeof comparison.headline === 'string' ? comparison.headline : null);
  if (!headline) return null;
  const raw = lang === 'ur' && Array.isArray(comparison.bodyUr) ? comparison.bodyUr : comparison.body;
  const body = Array.isArray(raw) ? raw.filter((b): b is string => typeof b === 'string') : [];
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
  lang: Lang = 'en',
): Rendered {
  const c = COPY[lang];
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
    if (name === 'computeTariffCharges' && isRow(result)) piece = renderCharges(result, c);
    else if (name === 'slabHeadroom' && isRow(result)) piece = renderHeadroom(result, c);
    else if (name === 'rankedActions') piece = renderActions(result, c, lang);
    else if (name === 'adviseSolarBothPaths' && isRow(result)) piece = renderVerdict(result, lang);
    if (!piece || seenText.has(piece)) continue;
    seenTool.add(name);
    seenText.add(piece);
    parts.push(piece);
  }

  if (parts.length === 0) return { substantive: false, text: c.noAnswer };

  return {
    substantive: true,
    text: parts.join('\n\n') + '\n\n' + c.straightFromCalc,
  };
}

/**
 * The target plan, written out by us rather than by the model.
 *
 * WHY THIS ONE ANSWER IS NOT THE MODEL'S TO WRITE.
 *
 * Three attempts at instructing it failed, each in a different way. It padded
 * the plan with air conditioner swaps lifted from the ranked list. Told not to,
 * it rebuilt the steps out of its own earlier reply and put the same air
 * conditioner in twice, once as "an hour less" and once as "3.6 hours less".
 * Told that earlier answers were superseded, it quoted the planner's TOTAL,
 * Rs 8,228, over a list of steps it had invented that did not add up to it.
 *
 * That last one is the worst outcome available: a correct headline over
 * fiction. And the steps are the part a household actually acts on.
 *
 * So the plan is rendered here, from the planner's own levers, and the model
 * does not get a turn on it. Every figure is the engine's, the steps are the
 * engine's, and the total is the sum of the steps because it is computed from
 * them. The model still answers everything else, including any follow-up about
 * the plan; it just does not get to rewrite the arithmetic.
 */
export function renderTargetPlan(
  plan: {
    targetBillPkr: number;
    gapPkr: number;
    reachedBillPkr: number;
    reachesTarget: boolean;
    totalMonthlySavingPkr: number;
    levers: readonly {
      label: string;
      labelUr: string;
      monthlySavingPkr: number;
      costPkr?: readonly [number, number];
      paybackMonths?: readonly [number, number];
    }[];
  },
  lang: Lang = 'en',
): string | null {
  if (plan.levers.length === 0) return null;
  const c = COPY[lang];
  const money = (n: number) => `Rs ${Math.round(n).toLocaleString('en-PK')}`;

  const lines: string[] = [fill(c.planGap, { gap: money(plan.gapPkr) })];

  plan.levers.forEach((lever, i) => {
    let line = `${i + 1}. ${lang === 'ur' ? lever.labelUr : lever.label}. ` +
      fill(c.planSaves, { amount: money(lever.monthlySavingPkr) });
    /* Cost and payback only, on the steps that have them. This is the one
       extra clause a step is allowed, because "replace the fan" without a
       price is not a decision anybody can make. */
    if (lever.costPkr) {
      line += ' ' + fill(c.planCost, {
        low: money(lever.costPkr[0]),
        high: money(lever.costPkr[1]),
      });
      if (lever.paybackMonths) {
        line += ' ' + fill(c.planPayback, {
          from: Math.round(lever.paybackMonths[0]),
          to: Math.round(lever.paybackMonths[1]),
        });
      }
    }
    lines.push(line);
  });

  lines.push(
    fill(plan.reachesTarget ? c.planTotal : c.planTotalShort, {
      total: money(plan.totalMonthlySavingPkr),
      lands: money(plan.reachedBillPkr),
      target: money(plan.targetBillPkr),
    }),
  );
  return lines.join('\n');
}

/** Shown when the rate limit, the spend cap or the turn cap trips. */
export const FORM_FALLBACK = COPY.en.formFallback;
export const TURN_CAP_MESSAGE = COPY.en.turnCap;
export const NO_PROVIDER_MESSAGE = COPY.en.noProvider;

/**
 * The same three, in the reader's language.
 *
 * The English constants above stay exported and unchanged: they are what the
 * red-team suite asserts against and what every caller that has no language to
 * hand still gets.
 */
export const fixedMessage = (
  key: 'formFallback' | 'turnCap' | 'noProvider',
  lang: Lang = 'en',
): string => COPY[lang][key];
