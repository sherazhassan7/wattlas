/**
 * Wattlas Bill Assistant - the one household context.
 *
 * THE INSIGHT THIS FILE IS BUILT ON. The form, a photograph of a bill, and a
 * conversation are not three features. They are three ways of filling in one
 * object. Before this, a household that had just typed every field into the
 * form was asked for them again by the chat, because the chat had no idea the
 * form existed.
 *
 * WHAT MOVES BETWEEN PAGES: the INPUTS, never the computed results. Two
 * reasons, and the second is the important one. Results are large - serialising
 * one solar assessment into a prompt is what produced a 48,000-token turn - and
 * re-running the engine on the chat side costs microseconds. But more than
 * that, carrying inputs means the two pages cannot disagree: there is one
 * engine and one set of inputs, so there is one answer. Carrying results would
 * let a stale figure survive a data-file change and contradict the live page
 * sitting next to it.
 */

import appliancesJson from '@/data/appliance-wattages.json';
import type { ApplianceCount } from '@/lib/bill/appliances';
import { sanitiseCustom } from '@/lib/bill/customAppliances';
import type { CustomAppliance } from '@/lib/bill/customAppliances';
import type { Household } from '@/lib/solar/types';

/**
 * Bump when the shape below changes incompatibly.
 *
 * A tab left open across a deploy will hold a payload written by the previous
 * version. Reading it blind would crash the chat on a missing field; the
 * version check turns that into a clean "start again", which is what a user
 * would want anyway.
 */
export const CONTEXT_VERSION = 1;

export const CONTEXT_KEY = 'wattlas.billContext';

export interface HouseholdContext {
  readonly source: 'form' | 'photo' | 'chat';
  /** ISO. Shown to the user so they know how old the figures are. */
  readonly capturedAt: string;
  readonly household: Household;
  readonly billMonth: number;
  readonly billAmountPkr: number | null;
  readonly inventory: readonly ApplianceCount[];
  /**
   * Appliances the household typed in themselves, not from the catalogue.
   *
   * Carried as INPUTS like everything else here, so the chat expands them into
   * the same breakdown the results page computed rather than being handed a
   * result it cannot check. See lib/bill/customAppliances.ts.
   */
  readonly customAppliances?: readonly CustomAppliance[];
  /**
   * Derived from `household.meterType`, not asked separately: the bill answers
   * it. Kept as a field because the guard and the prompt both read it.
   */
  readonly hasTouMeter: boolean;
  readonly daysElapsed: number | null;
  readonly daysInCycle?: number;
  /** From a photo's twelve-month history, when available. */
  readonly consumptionHistory?: readonly { month: string; units: number }[];
  /**
   * Fields WE filled in because the household did not.
   *
   * Every one of these used to be compulsory: a context missing the city or the
   * sanctioned load was rejected outright, which meant there was no way to
   * represent "they did not answer" and therefore no way to let them skip. The
   * form worked around it for the sanctioned load alone; the photo review
   * screen did not work around it at all and simply refused to submit.
   *
   * So the defaults are applied here, once, and named here. Anything that
   * quotes a figure can check whether the household actually gave it - the
   * results page discloses them, and the assistant is told not to hand an
   * assumed number back as if it were theirs.
   */
  readonly assumed: readonly string[];
}

interface StoredContext {
  readonly version: number;
  readonly context: HouseholdContext;
}

/* -------------------------------------------------------------------------- */
/* Validation                                                                  */
/* -------------------------------------------------------------------------- */

const STATUSES = ['lifeline', 'protected', 'unprotected'];
const OCCUPANCY = ['someone_home', 'empty_daytime'];
const PHASES = ['single', 'three', 'unknown'];

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

/**
 * Parse a payload from storage or from the network into a context we trust.
 *
 * Returns null rather than throwing on anything unexpected. This runs on data
 * that came from a browser tab and, on the server, from a request body, so
 * "unexpected" includes both a stale shape and a hostile one. A null here means
 * the chat starts cold, which is a mild inconvenience; a throw here would mean
 * the chat is down.
 */
/**
 * What we assume when the household does not say.
 *
 * ONE number is genuinely required - the units on the bill - because there is
 * nothing to compute without it. Everything here is a field that used to block
 * submission and now does not.
 *
 * The values are not arbitrary. 3 kW is the common single-phase domestic
 * sanction and the figure on the reference bill this engine was settled
 * against. `unprotected` is the correct answer above 200 units and the safe one
 * below, since protected status is a benefit and assuming it would understate
 * the bill. `unknown` is already a legitimate value for the phase rather than a
 * stand-in for one. Lahore is the largest DISCO area in the dataset, and the
 * city only moves the solar estimate.
 */
export const ASSUMED = {
  sanctionedLoadKw: 3,
  city: 'Lahore',
  status: 'unprotected' as const,
  occupancy: 'someone_home' as const,
  connectionPhase: 'unknown' as const,
} as const;

/** The most units a domestic connection plausibly records in a month. */
const MAX_UNITS = 20_000;

export function parseContext(raw: unknown): HouseholdContext | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;

  const h = r.household;
  if (!h || typeof h !== 'object') return null;
  const hh = h as Record<string, unknown>;

  /* THE ONE HARD REQUIREMENT.
     Units is the number this whole engine is built on - the slab, the rate, the
     breakdown and every saving are all functions of it - so without it there is
     no answer to give, only a form to fill in. Everything below it is filled in
     from ASSUMED and recorded. */
  const monthlyUnits = num(hh.monthlyUnits);
  if (monthlyUnits === null || monthlyUnits <= 0 || monthlyUnits > MAX_UNITS) return null;

  const assumed: string[] = [];
  /** Take what they gave, or assume, and remember which happened. */
  function given<T>(field: string, value: T | null | undefined, fallback: T): T {
    if (value === null || value === undefined) {
      assumed.push(field);
      return fallback;
    }
    return value;
  }

  const loadEntered = num(hh.sanctionedLoadKw);
  const sanctionedLoadKw = given(
    'sanctionedLoadKw',
    loadEntered !== null && loadEntered > 0 && loadEntered <= 500 ? loadEntered : null,
    ASSUMED.sanctionedLoadKw,
  );

  const monthEntered = num(r.billMonth);
  const billMonth = given(
    'billMonth',
    monthEntered !== null && Number.isInteger(monthEntered) && monthEntered >= 1 && monthEntered <= 12
      ? monthEntered
      : null,
    new Date().getMonth() + 1,
  );

  const city = given(
    'city',
    typeof hh.city === 'string' && hh.city ? hh.city : null,
    ASSUMED.city,
  );
  const status = given(
    'status',
    typeof hh.status === 'string' && STATUSES.includes(hh.status)
      ? (hh.status as Household['status'])
      : null,
    ASSUMED.status,
  );
  const occupancy = given(
    'occupancy',
    typeof hh.occupancy === 'string' && OCCUPANCY.includes(hh.occupancy)
      ? (hh.occupancy as Household['occupancy'])
      : null,
    ASSUMED.occupancy,
  );
  const connectionPhase = given(
    'connectionPhase',
    typeof hh.connectionPhase === 'string' && PHASES.includes(hh.connectionPhase)
      ? (hh.connectionPhase as Household['connectionPhase'])
      : null,
    ASSUMED.connectionPhase,
  );

  const meterType = hh.meterType === 'tou' ? 'tou' : 'standard';
  const offPeakUnits = num(hh.offPeakUnits);
  const peakUnits = num(hh.peakUnits);
  const mdiKw = num(hh.mdiKw);

  const existing = hh.existingSystem;
  let existingSystem: Household['existingSystem'];
  if (existing && typeof existing === 'object') {
    const e = existing as Record<string, unknown>;
    const kwp = num(e.kwp);
    if (kwp !== null && kwp > 0) {
      existingSystem = {
        kwp,
        path: e.path === 'independent' ? 'independent' : 'grid_tied',
        ...(typeof e.agreementDate === 'string' ? { agreementDate: e.agreementDate } : {}),
        ...(num(e.monthlyExportKwh) !== null
          ? { monthlyExportKwh: num(e.monthlyExportKwh) as number }
          : {}),
      };
    }
  }

  const inventory: ApplianceCount[] = Array.isArray(r.inventory)
    ? (r.inventory as unknown[])
        .map((i) => (i && typeof i === 'object' ? (i as Record<string, unknown>) : {}))
        .filter((i) => typeof i.id === 'string' && (num(i.count) ?? 0) > 0)
        .map((i) => ({
          id: String(i.id),
          count: num(i.count) as number,
          ...(num(i.watts) !== null ? { watts: num(i.watts) as number } : {}),
          ...(num(i.hoursPerDay) !== null ? { hoursPerDay: num(i.hoursPerDay) as number } : {}),
        }))
        .slice(0, 40)
    : [];

  const history = Array.isArray(r.consumptionHistory)
    ? (r.consumptionHistory as unknown[])
        .map((i) => (i && typeof i === 'object' ? (i as Record<string, unknown>) : {}))
        .filter((i) => typeof i.month === 'string' && num(i.units) !== null)
        .map((i) => ({ month: String(i.month).slice(0, 12), units: num(i.units) as number }))
        .slice(0, 12)
    : undefined;

  return {
    source: r.source === 'photo' || r.source === 'chat' ? r.source : 'form',
    capturedAt: typeof r.capturedAt === 'string' ? r.capturedAt : new Date().toISOString(),
    household: {
      city,
      monthlyUnits: Math.round(monthlyUnits),
      status,
      sanctionedLoadKw,
      occupancy,
      connectionPhase,
      meterType,
      ...(offPeakUnits !== null ? { offPeakUnits } : {}),
      ...(peakUnits !== null ? { peakUnits } : {}),
      ...(mdiKw !== null ? { mdiKw } : {}),
      ...(existingSystem ? { existingSystem } : {}),
    },
    billMonth: Math.round(billMonth),
    billAmountPkr: num(r.billAmountPkr),
    inventory,
    /* Sanitised here rather than trusted, for the same reason everything else
       in this function is: a context arrives from a browser tab or a request
       body, and both are outside our control. */
    ...(Array.isArray(r.customAppliances) && r.customAppliances.length
      ? { customAppliances: sanitiseCustom(r.customAppliances as CustomAppliance[]) }
      : {}),
    // Derived, not trusted from the payload: the meter type is the fact and
    // this flag is a view of it. Two fields that can disagree is how a
    // household ends up being told about peak hours they do not have.
    hasTouMeter: meterType === 'tou',
    daysElapsed: num(r.daysElapsed),
    ...(num(r.daysInCycle) !== null ? { daysInCycle: num(r.daysInCycle) as number } : {}),
    ...(history && history.length ? { consumptionHistory: history } : {}),
    /* Whatever the caller already knew it had assumed, plus whatever this pass
       had to fill in. A context that crosses to the server and back must not
       forget which of its figures were ours. */
    assumed: Array.from(
      new Set([
        ...(Array.isArray(r.assumed) ? (r.assumed as unknown[]).filter((x) => typeof x === 'string') as string[] : []),
        ...assumed,
      ]),
    ),
  };
}

/* -------------------------------------------------------------------------- */
/* Storage                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * `sessionStorage`, deliberately.
 *
 * Not `localStorage`: bill data should not outlive the tab. Someone checking
 * their bill on a shared machine has not agreed to leave their consumption
 * behind for the next person, and a session that clears itself needs no
 * "forget me" button to be honest about.
 *
 * Not URL parameters: those land in browser history, in the referrer header,
 * and in every server access log between here and the user. A household's
 * consumption is not something to put in a log line by accident.
 */
/**
 * Fired after a write, so a chat panel already on screen can pick the context
 * up without a navigation.
 *
 * Needed by the two-column desktop layout, where the results and the
 * conversation are on screen together: there is no page transition to hang the
 * handoff off, and polling storage would be worse than saying so.
 */
export const CONTEXT_EVENT = 'wattlas:billContext';

/**
 * "Put my figures into the conversation, visibly, now."
 *
 * Separate from CONTEXT_EVENT on purpose. That one is a data event - the
 * context changed, anything holding it should re-read - and it fires on every
 * form submission, which is not something the reader asked for. This one is a
 * user INTENT, fired only by a button press, and the chat responds by adding a
 * turn the reader can see. Firing a visible message on every silent context
 * write would put a wall of figures in the transcript nobody requested.
 *
 * The detail carries the message text so the sender decides the wording; the
 * results page knows which section the button sat under and the chat does not.
 */
export const CONTEXT_HANDOFF = 'wattlas:billHandoff';

export interface HandoffDetail {
  /** Sent immediately as a user turn. */
  readonly message?: string;
  /** Put in the composer and focused, but NOT sent. */
  readonly prefill?: string;
  /**
   * A first turn FROM him, and what to offer next, both already worked out.
   *
   * Handing the assistant a household's figures used to need two deliberate
   * presses: one to open him, one to send the summary. Both were easy to miss,
   * and a chat that opens empty after you have just filled in a form is a chat
   * that asks you to think of a question when you came here to be told
   * something.
   *
   * So this arrives with the results. It carries FINISHED TEXT rather than a
   * request to generate some: the figures are already computed on the page it
   * came from, so composing the opener there costs nothing, cannot invent a
   * number, and cannot fail. The suggestions are built from the same figures,
   * which is what makes them worth tapping — "why is my air conditioner
   * costing so much" beats "what is a unit" when we already know it is their
   * biggest line.
   */
  readonly opening?: {
    readonly text: string;
    readonly questions: readonly string[];
  };
}

/**
 * The same intent, buffered, for when nobody is listening yet.
 *
 * The chat used to be a column mounted permanently beside the results, so a
 * CustomEvent always had a listener. It is now a launcher: the panel behind it
 * does not exist until someone opens it, and an event dispatched into an empty
 * room is simply lost. That would make "Ask about these figures" do nothing on
 * the one press that matters most - the first.
 *
 * Holding the last request in a module variable fixes it without either side
 * learning about the other. The launcher opens the panel; the panel drains this
 * once it has mounted and read its context. A panel that IS already listening
 * takes the event first and clears the buffer in the handler, so the message
 * can never arrive twice.
 */
let pendingHandoff: HandoffDetail | null = null;

export function requestHandoff(detail: HandoffDetail): void {
  if (typeof window === 'undefined') return;
  pendingHandoff = detail;
  window.dispatchEvent(new CustomEvent(CONTEXT_HANDOFF, { detail }));
}

/**
 * Did the READER ask for this, or did the page just hand something over?
 *
 * Two different things travel on the handoff event. Pressing "Ask about these
 * figures", or an "Ask about this" beside a section, carries a `message` or a
 * `prefill`: somebody asked, so the panel should open. The results page also
 * hands over a worked-out opening line the moment it renders, carrying only
 * `opening`, and nobody asked for that.
 *
 * Both used to open the panel, so submitting the form threw the chat over the
 * results before the reader had seen a single figure of their own. The rule is
 * named here rather than written inline in the launcher so it can be tested,
 * and so that adding a `message` to the automatic handoff - which would bring
 * the behaviour back - fails a test rather than shipping.
 */
export function handoffWasAskedFor(detail: HandoffDetail | null | undefined): boolean {
  return !!detail?.message || !!detail?.prefill;
}

/** Claim the buffered handoff, if there is one. Reading it clears it. */
export function takePendingHandoff(): HandoffDetail | null {
  const detail = pendingHandoff;
  pendingHandoff = null;
  return detail;
}

export function writeContext(ctx: HouseholdContext): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: StoredContext = { version: CONTEXT_VERSION, context: ctx };
    window.sessionStorage.setItem(CONTEXT_KEY, JSON.stringify(payload));
    window.dispatchEvent(new CustomEvent(CONTEXT_EVENT));
  } catch {
    // Storage can be full or blocked outright in private mode. Losing the
    // handoff means the chat asks for the figures again, which is the old
    // behaviour and survivable; throwing here would break the button.
  }
}

export function readContext(): HouseholdContext | null {
  if (typeof window === 'undefined') return null;
  let raw: string | null;
  try {
    raw = window.sessionStorage.getItem(CONTEXT_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredContext>;
    // A payload from an older deploy is discarded, not repaired. Guessing at
    // what a missing field used to mean is how a wrong number reaches a user.
    if (parsed?.version !== CONTEXT_VERSION) {
      clearContext();
      return null;
    }
    return parseContext(parsed.context);
  } catch {
    clearContext();
    return null;
  }
}

export function clearContext(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(CONTEXT_KEY);
    window.dispatchEvent(new CustomEvent(CONTEXT_EVENT));
  } catch {
    /* nothing to do */
  }
}

/* -------------------------------------------------------------------------- */
/* What the model is told                                                      */
/* -------------------------------------------------------------------------- */

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const MONTHS_UR = [
  'جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون',
  'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر',
];

/**
 * The terse summary that goes into the system prompt.
 *
 * Around a hundred tokens for a fully-filled household, and it must stay in
 * that region. The temptation is to paste
 * the engine result in here so the model "knows everything", and that
 * reintroduces the token problem through a different door: the prompt is sent
 * on every turn, so a fat summary is a tax on the whole conversation rather
 * than on one tool call. Everything beyond these fields comes from a tool, and
 * the tools now run without asking the user for what they have already given.
 */
/** id -> the words on the form, so the summary reads as English. */
const APPLIANCE_LABELS = new Map(
  (appliancesJson.appliances as unknown as { id: string; label: string }[]).map((a) => [
    a.id,
    a.label.toLowerCase(),
  ]),
);

export function summariseForPrompt(ctx: HouseholdContext): string {
  const h = ctx.household;
  const bits = [
    `${h.monthlyUnits} units in ${MONTHS[ctx.billMonth - 1]}`,
    `${h.city}`,
    `${h.status}`,
    `${h.sanctionedLoadKw} kW sanctioned`,
    h.occupancy === 'someone_home' ? 'someone home in the day' : 'empty in the day',
    `${h.connectionPhase} phase`,
    ctx.hasTouMeter
      ? `time-of-use meter, ${h.offPeakUnits ?? '?'} off-peak and ${h.peakUnits ?? '?'} peak units, no slabs`
      : 'no time-of-use meter',
    h.existingSystem
      ? `already has ${h.existingSystem.kwp} kW of solar`
      : 'no solar yet',
  ];

  // Everything the household actually told us, whether or not a tool happens to
  // want it. The earlier version listed only the fields the tools consumed,
  // which meant the model could not answer "what was my bill" about a figure
  // sitting in its own context, and could not tell an empty appliance list from
  // one it had not been shown.
  if (ctx.billAmountPkr !== null) bits.push(`bill was Rs ${ctx.billAmountPkr}`);
  if (h.mdiKw !== undefined) bits.push(`MDI ${h.mdiKw} kW`);
  if (ctx.daysElapsed !== null) {
    bits.push(`${ctx.daysElapsed} of ${ctx.daysInCycle ?? 30} days into the cycle`);
  }
  if (ctx.consumptionHistory?.length) {
    bits.push(
      `history: ${ctx.consumptionHistory.map((m) => `${m.month} ${m.units}`).join(', ')}`,
    );
  }

  // The appliance LIST, not just its length. This is an input the household
  // typed, so quoting it back is quoting them to themselves; the breakdown of
  // what each one costs stays behind buildBreakdown, because that is a
  // calculation and calculations are the tools' job.
  /* Labels, not ids. This used to emit "4 fan_ceiling_old, 1 ac_1_5ton", which
     the model cannot repeat to a household without sounding like a database,
     and which it therefore tended to paraphrase away into "your fans" - part of
     why the replies read as generic. The hours matter too: the form now asks
     for them, and two houses with the same list and different hours are not the
     same house. */
  if (ctx.customAppliances?.length) {
    bits.push(
      `they also told us about: ${ctx.customAppliances
        .map((c) => `${c.count} x ${c.name} at ${c.hoursPerDay}h a day, mostly ${c.when}`)
        .join(', ')}`,
    );
  }

  bits.push(
    ctx.inventory.length
      ? `appliances: ${ctx.inventory
          .map((i) => {
            const label = APPLIANCE_LABELS.get(i.id) ?? i.id;
            const hours = i.hoursPerDay !== undefined ? ` at ${i.hoursPerDay}h a day` : '';
            return `${i.count} x ${label}${hours}`;
          })
          .join(', ')}`
      : 'no appliance list yet',
  );

  /* WHAT THEY DID NOT TELL US.
     Stated separately and last, because the difference matters more than any
     single value: handing an assumed figure back to a household as if it were
     theirs is the fastest way to lose them, and the model cannot tell the two
     apart from a list of numbers. */
  const line = bits.join('; ') + '.';
  if (ctx.assumed.length === 0) return line;
  return (
    line +
    ` NOT FROM THEM, assumed by us because they skipped the question: ` +
    `${ctx.assumed.join(', ')}. Never quote one of these back as if they gave it. ` +
    `If it matters to the answer, say you assumed it and offer to use their real figure.`
  );
}


/**
 * Every number in the context, for the guard whitelist.
 *
 * These sit on the same footing as numbers the user typed, because that is what
 * they are: figures the household read off their own bill and gave us, whether
 * they arrived through the form, a photograph or a sentence. A reply quoting
 * them back is quoting the household to itself.
 */
export function contextNumbers(ctx: HouseholdContext): number[] {
  const h = ctx.household;
  const out: number[] = [h.monthlyUnits, h.sanctionedLoadKw, ctx.billMonth];
  if (ctx.billAmountPkr !== null) out.push(ctx.billAmountPkr);
  if (ctx.daysElapsed !== null) out.push(ctx.daysElapsed);
  if (ctx.daysInCycle !== undefined) out.push(ctx.daysInCycle);
  if (h.offPeakUnits !== undefined) out.push(h.offPeakUnits);
  if (h.peakUnits !== undefined) out.push(h.peakUnits);
  if (h.mdiKw !== undefined) out.push(h.mdiKw);
  if (h.existingSystem) {
    out.push(h.existingSystem.kwp);
    if (h.existingSystem.monthlyExportKwh !== undefined) {
      out.push(h.existingSystem.monthlyExportKwh);
    }
  }
  for (const i of ctx.inventory) {
    out.push(i.count);
    if (i.watts !== undefined) out.push(i.watts);
    if (i.hoursPerDay !== undefined) out.push(i.hoursPerDay);
  }
  for (const m of ctx.consumptionHistory ?? []) out.push(m.units);
  return out;
}

/**
 * The figures, written out as the household would say them.
 *
 * Phrased in the first person because it is inserted as a USER turn, not an
 * assistant one. That distinction is not cosmetic. As a user turn it reads as
 * "here is what I told it", which is true and checkable against the form on the
 * left; as an assistant turn it would read as the tool announcing what it
 * knows about you, which is a different and worse thing to put on a screen.
 * It also means every figure in it reaches the guard through `userMessages`,
 * on the same footing as anything else the household typed.
 */
export function contextSummaryMessage(ctx: HouseholdContext, lang: 'en' | 'ur' = 'en'): string {
  const h = ctx.household;
  const lines: string[] = [];
  /* This message is shown as the READER'S own turn in the transcript - it is
     the whole reason the handoff is visible rather than silent, so that they
     can check it against the form they just filled. Somebody checking their
     own words against their own form should not have to do it in a second
     language. The model reads it too and does not mind either way. */
  const ur = lang === 'ur';

  if (ur) {
    lines.push(
      `${MONTHS_UR[ctx.billMonth - 1]} میں ${h.monthlyUnits} units، سینکشنڈ لوڈ ${h.sanctionedLoadKw} kW، ` +
        `${h.city}، ${STATUS_UR[h.status] ?? h.status}۔`,
    );
    lines.push(
      ctx.hasTouMeter
        ? `ٹائم آف یوز میٹر: ${h.offPeakUnits ?? '؟'} کم قیمت units اور ${h.peakUnits ?? '؟'} مہنگے units۔`
        : 'عام میٹر، ٹائم آف یوز نہیں۔',
    );
    lines.push(
      (h.connectionPhase === 'unknown'
        ? 'مجھے معلوم نہیں کہ میرا کنکشن سنگل فیز ہے یا تھری فیز'
        : `${h.connectionPhase === 'single' ? 'سنگل' : 'تھری'} فیز کنکشن`) +
        `، ${h.occupancy === 'someone_home' ? 'دن میں کوئی گھر پر ہوتا ہے' : 'دن میں گھر خالی رہتا ہے'}۔`,
    );
    if (ctx.billAmountPkr !== null) lines.push(`بل پر کل رقم: Rs ${ctx.billAmountPkr}۔`);
    if (h.mdiKw !== undefined) lines.push(`MDI ${h.mdiKw} kW۔`);
    if (ctx.daysElapsed !== null) {
      lines.push(`${ctx.daysInCycle ?? 30} دن کے سائیکل کے ${ctx.daysElapsed} دن گزر چکے ہیں۔`);
    }
    lines.push(
      h.existingSystem
        ? `میرے پاس پہلے سے ${h.existingSystem.kwp} kW سولر ہے۔`
        : 'ابھی سولر نہیں ہے۔',
    );
    if (ctx.consumptionHistory?.length) {
      lines.push(
        `پچھلے مہینے: ${ctx.consumptionHistory.map((m) => `${m.month} ${m.units} units`).join('، ')}۔`,
      );
    }
    lines.push(
      ctx.inventory.length
        ? `میرے گھر میں جو چیزیں چلتی ہیں: ${ctx.inventory
            .map((i) => `${i.count} × ${applianceName(i.id)}`)
            .join('، ')}۔`
        : 'میں نے ابھی کوئی چیز درج نہیں کی۔',
    );
    return `یہ میرے اعداد ہیں۔\n${lines.join('\n')}`;
  }

  lines.push(
    `${h.monthlyUnits} units in ${MONTHS[ctx.billMonth - 1]}, ` +
      `${h.sanctionedLoadKw} kW sanctioned load, in ${h.city}, ${h.status}.`,
  );

  if (ctx.hasTouMeter) {
    lines.push(
      `Time-of-use meter: ${h.offPeakUnits ?? '?'} off-peak units and ${h.peakUnits ?? '?'} peak units.`,
    );
  } else {
    lines.push('Ordinary meter, not time-of-use.');
  }

  lines.push(
    (h.connectionPhase === 'unknown'
      ? 'I am not sure whether my connection is single or three phase'
      : `${h.connectionPhase} phase connection`) +
      `, ${h.occupancy === 'someone_home' ? 'someone home during the day' : 'house empty during the day'}.`,
  );
  if (ctx.billAmountPkr !== null) lines.push(`Bill total printed: Rs ${ctx.billAmountPkr}.`);
  if (h.mdiKw !== undefined) lines.push(`MDI ${h.mdiKw} kW.`);
  if (ctx.daysElapsed !== null) {
    lines.push(`${ctx.daysElapsed} days into a ${ctx.daysInCycle ?? 30}-day cycle.`);
  }
  if (h.existingSystem) {
    lines.push(`Already have ${h.existingSystem.kwp} kW of solar.`);
  } else {
    lines.push('No solar yet.');
  }
  if (ctx.consumptionHistory?.length) {
    lines.push(
      `Previous months: ${ctx.consumptionHistory.map((m) => `${m.month} ${m.units} units`).join(', ')}.`,
    );
  }

  /* Every appliance, named and counted - not "13 appliance types listed".
     The count was what the reader saw, and it told them nothing about whether
     the right things had been carried across; when the next answer then went
     wrong they had no way to tell whether the list was missing or the answer
     was. Naming them makes the handoff checkable against the form on the left,
     which is the entire reason this message is visible rather than silent.

     It also does real work for the guard. This is a USER turn, so every figure
     in it is whitelisted through `userMessages`, and that includes the counts. */
  if (ctx.inventory.length) {
    lines.push(
      `Appliances I run: ${ctx.inventory
        .map((i) => `${i.count} × ${applianceName(i.id)}`)
        .join(', ')}.`,
    );
  } else {
    lines.push('I have not listed any appliances yet.');
  }

  return `Here are my figures.\n${lines.join('\n')}`;
}

const STATUS_UR: Record<string, string> = {
  protected: 'محفوظ (protected)',
  unprotected: 'غیر محفوظ (unprotected)',
  lifeline: 'لائف لائن',
};

/**
 * An appliance id as a person would say it.
 *
 * A fallback, not a lookup: the catalogue lives server-side and this runs in the
 * browser, so importing it here would ship the whole wattage table to a phone to
 * produce a handful of words. The ids are already written to be read
 * ("ac_1_5ton_inverter"), so unpicking them is enough - and if one is ever
 * renamed, the worst case is that the household sees the raw id, not that the
 * message is wrong.
 */
function applianceName(id: string): string {
  return id
    .replace(/_/g, ' ')
    .replace(/\b1 5ton\b/g, '1.5 ton')
    .replace(/\b(\d+)ton\b/g, '$1 ton')
    .trim();
}


/**
 * The line the chat opens with when it already knows the household.
 *
 * In his voice, and it opens with the number, which is the rule he is held to
 * everywhere else. "I have your figures" is a system talking about itself;
 * "451 units" is the thing the household came here about.
 */
export function greeting(
  ctx: HouseholdContext,
  /**
   * The sentence with `{units}` and `{city}` in it, from the dictionary.
   *
   * Optional, and the English stays here as the default, so every existing
   * caller and every test is unaffected. It is a template rather than three
   * concatenated pieces because Urdu puts the city first - "لاہور میں 451
   * یونٹ" - and a function that glues fragments in a fixed order cannot say
   * that at all.
   */
  template = '{units} units in {city}. I have your bill in front of me. Ask.',
  /** The city as the reader spells it. Defaults to the stored English name. */
  city = ctx.household.city,
): string {
  return template
    .replace('{units}', String(ctx.household.monthlyUnits))
    .replace('{city}', city);
}
