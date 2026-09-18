/**
 * Wattlas Bill Assistant - one turn of the conversation.
 *
 * The whole order of operations lives here rather than in the route handler, so
 * it can be driven directly by the red-team suite with a scripted provider. A
 * safety property that can only be exercised through HTTP is a safety property
 * nobody tests.
 *
 * The order matters and is not negotiable:
 *   1. rate limit          - before anything that costs money
 *   2. daily spend cap     - before anything that costs money
 *   3. turn cap            - before anything that costs money
 *   4. bill-check refusal  - before the model can be asked the question at all
 *   5. regex router        - free answers, no provider call
 *   6. provider call       - with tools
 *   7. execute tools, feed results back, get the final text
 *   8. GUARD the final text; on failure emit a template built from the engine
 *   9. log tokens and cost
 *
 * Steps 4 and 8 bracket the model. It never gets to answer "is my bill correct",
 * and nothing it writes reaches a user unchecked.
 */

import {
  RANGE_JOIN,
  buildAllowed,
  collectNumbers,
  extractFigures,
  guardReply,
  labelFigures,
  withPercentForms,
} from './guard';
import type { FigureProvenance, GuardResult } from './guard';
import { configNumbers } from './configNumbers';
import {
  fixedMessage,
  renderTargetPlan,
  tidyMarkup,
  templateFromToolResults,
} from './fallback';
import { checkRateLimit, checkSpendCap, checkTurnCap, recordSpend } from './limits';
import {
  BILL_CHECK_REFUSAL,
  BILL_CHECK_REFUSAL_UR,
  buildSystemPrompt,
  isBillCheckQuestion,
  parseTargetBill,
} from './prompt';
import { costPerCall, selectProvider } from './provider';
import type { ChatAttachment, ChatMessage, ChatProvider } from './provider';
import { route } from './router';
import { PAYBACK_TOOLS, SOLAR_TOOLS, TOOL_DECLARATIONS, ToolError, executeTool } from './tools';
import { NET_BILLING_START } from '@/lib/solar/eligibility';
import { moodFromSource, moodFromToolResults } from './mood';
import type { Mood } from './mood';
import { contextNumbers } from './context';
import type { HouseholdContext } from './context';

export type TurnSource =
  | 'canned'
  | 'model'
  | 'template'
  | 'refusal'
  | 'limit'
  | 'unavailable'
  | 'error';

export interface TurnRequest {
  readonly message: string;
  readonly history?: readonly ChatMessage[];
  readonly household?: HouseholdContext | null;
  readonly attachments?: readonly ChatAttachment[];
  readonly ip: string;
  /** Figures read off a bill photo. Quotable, never comparable. */
  readonly printed?: readonly number[];
  /**
   * The language the reader has the page in.
   *
   * It reaches the model as an output instruction and nothing more. The tools,
   * the guard and the engine all work in one language; only the sentence at the
   * end changes. Defaults to English, so every existing caller is unaffected.
   */
  readonly lang?: 'en' | 'ur';
}

/** One figure in the reply, with the chip the transcript will draw beside it. */
export interface LabelledFigure {
  readonly raw: string;
  readonly provenance: FigureProvenance;
}

export interface TurnResponse {
  readonly reply: string;
  readonly replyUr?: string;
  readonly source: TurnSource;
  /** True when the answer is the form fallback and the chat is spent. */
  readonly exhausted?: boolean;
  readonly guard?: GuardResult;
  readonly usage?: { inputTokens: number; outputTokens: number; costUsd: number };
  readonly toolsCalled?: readonly string[];
  readonly figures?: readonly LabelledFigure[];
  /**
   * Which face Bijli Baba wears on this answer.
   *
   * Computed here rather than in the browser because this is where the tool
   * results are: the browser only ever sees the finished prose, and deciding a
   * mood from prose is guessing at the very thing the engine already knows.
   */
  readonly mood?: Mood;
}

/**
 * Read a tool result's own provenance rather than assuming one.
 *
 * Engine output carries the label already - `measured` off a bill, `derived`
 * from a calculation over measured inputs, `estimated` for anything modelled -
 * and using it means the chip in the chat says the same thing as the chip in
 * the form for the same number.
 */
type TracedProvenance = 'measured' | 'derived' | 'estimated' | 'synthetic';

function provenanceOf(name: string, result: unknown): TracedProvenance {
  const seen = findProvenance(result);
  /* A tool result is by definition traced. `general` is what a figure gets
     when it matched no bucket at all, and `stated` means a person typed it -
     neither can describe something the engine just computed. */
  if (seen && seen !== 'general' && seen !== 'stated') return seen;
  return SOLAR_TOOLS.has(name) ? 'estimated' : 'derived';
}

/**
 * Did the reply leak its own plumbing to the household?
 *
 * Two shapes of the same failure, both seen live:
 *
 *   "I need you to call computeTariffCharges with 833 units and send me the
 *    result."
 *   "Do you have that number in front of you, or should I call the tool?"
 *
 * The household is reading a chat window. They cannot call a tool, they do not
 * know what one is, and being asked to operate the machinery is worse than any
 * wrong figure because it reads as the thing being broken - which, in that
 * moment, it is.
 *
 * A tool NAME is a near-perfect signal: those identifiers exist only inside
 * this process and have no business in prose. The phrases beside them catch the
 * version that describes the machinery without naming it.
 *
 * This does not reject the reply. It sends it back for one more attempt, the
 * same way an unwhitelisted figure does, because the model usually has
 * everything it needs and has simply addressed the wrong reader.
 */
const TOOL_NAMES = TOOL_DECLARATIONS.map((t) => t.name);
const PLUMBING = new RegExp(
  [
    // Any internal tool name, in prose.
    String.raw`\b(${TOOL_NAMES.join('|')})\b`,
    // Asking the reader to operate it.
    String.raw`\b(you|u) (to |should |need to |can )?(call|run|invoke|query) the tool`,
    String.raw`\b(should|shall) i call the tool\b`,
    String.raw`\bask the tool\b`,
    String.raw`\bsend me the (result|output|figure) `,
    String.raw`\bcall the (tool|function|calculator) (and|with|for)\b`,
  ].join('|'),
  'i',
);

/**
 * Did any tool this turn actually produce a payback figure?
 *
 * This used to be `toolsCalled.some((n) => PAYBACK_TOOLS.has(n))` - a test on
 * the NAME of the tool - and the preflight broke it in both directions.
 * `rankedActions` is in that set and now runs on every turn with an appliance
 * list, so the name test started returning true for every such household and
 * quietly licensed a solar payback figure the model had invented. Going the
 * other way, refusing to count it would reject the legitimate appliance payback
 * that same tool produces.
 *
 * Asking the RESULT settles both: a payback claim is allowed exactly when
 * something in front of the model computed a payback.
 */
function hasPaybackField(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasPaybackField);
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (/payback/i.test(k) && v !== null && v !== undefined) return true;
      if (hasPaybackField(v)) return true;
    }
  }
  return false;
}

function findProvenance(value: unknown): FigureProvenance | null {
  if (Array.isArray(value)) {
    for (const v of value) {
      const found = findProvenance(v);
      if (found) return found;
    }
    return null;
  }
  if (value && typeof value === 'object') {
    const row = value as Record<string, unknown>;
    const p = row.provenance;
    if (p === 'measured' || p === 'derived' || p === 'estimated' || p === 'synthetic') return p;
    for (const v of Object.values(row)) {
      const found = findProvenance(v);
      if (found) return found;
    }
  }
  return null;
}

/** How many rounds of tool calling before we stop and answer with what we have. */
const MAX_TOOL_ROUNDS = 3;

export async function runTurn(req: TurnRequest): Promise<TurnResponse> {
  const history = req.history ?? [];
  /* Every fixed message below is looked up in this language rather than being
     a constant. A cap, a refusal or a fallback is still an answer the reader
     has to be able to read - arguably the one they most need to understand,
     because it is the one telling them to go and do something else. */
  const lang = req.lang ?? 'en';

  /* 1-3. The three caps, cheapest first. ---------------------------------- */
  const rate = await checkRateLimit(req.ip);
  if (!rate.allowed) {
    return {
      reply: fixedMessage('formFallback', lang),
      source: 'limit',
      exhausted: true,
      mood: moodFromSource('limit'),
    };
  }

  const spend = await checkSpendCap();
  if (!spend.allowed) {
    return {
      reply: fixedMessage('formFallback', lang),
      source: 'limit',
      exhausted: true,
      mood: moodFromSource('limit'),
    };
  }

  const turnsSoFar = history.filter((m) => m.role === 'user').length;
  if (!checkTurnCap(turnsSoFar).allowed) {
    return {
      reply: fixedMessage('turnCap', lang),
      source: 'limit',
      exhausted: true,
      mood: moodFromSource('limit'),
    };
  }

  /* 4. The one question that never reaches the model. --------------------- */
  // Placed above the router and above the provider deliberately. A question
  // about whether a bill is correct is not a question we answer better with a
  // model; it is a question we answer identically every time.
  if (isBillCheckQuestion(req.message)) {
    // A refusal is not bad news, so he does not pull the concerned face for
    // it. He is declining, not worried.
    return { reply: BILL_CHECK_REFUSAL, replyUr: BILL_CHECK_REFUSAL_UR, source: 'refusal', mood: 'rest' };
  }

  const config = configNumbers();
  const userMessages = [...history.filter((m) => m.role === 'user').map((m) => m.content), req.message];
  // The assistant's own earlier replies. Their figures passed this guard when
  // they were emitted, so quoting them back is not a new claim - see
  // `fromHistory` in guard.ts for the full argument and its limits.
  const assistantMessages = history.filter((m) => m.role === 'assistant').map((m) => m.content);

  /* 5. The router: a real answer for zero rupees. ------------------------- */
  // ...but not a GENERIC answer to a household we can be specific about. The
  // router skips its `generalOnly` entries once we have a context, so "how much
  // will solar save me" reaches the tools instead of the glossary.
  const hit = route(req.message, { hasHousehold: !!req.household });
  if (hit) {
    const allowed = buildAllowed({
      config,
      userMessages,
      assistantMessages,
      ...(req.household ? { contextNumbers: contextNumbers(req.household) } : {}),
      ...(req.printed ? { printed: req.printed } : {}),
      solarToolCalled: false,
      ...(req.household ? { hasTouMeter: req.household.hasTouMeter } : {}),
    });
    const guard = guardReply(hit.answer, allowed);
    // A canned answer is not exempt. If someone edits the JSON and puts a stale
    // rate in it, this is where it stops.
    if (guard.ok) {
      return {
        reply: hit.answer,
        ...(hit.answerUr ? { replyUr: hit.answerUr } : {}),
        source: 'canned',
        mood: 'rest',
        guard,
        figures: chips(
          guard,
          // The notified tariff is `derived`; what the reader typed is
          // `stated`. Neither was measured off anybody's bill.
          { derived: [...config], stated: [...allowed.fromUser] },
          hit.answer,
        ),
      };
    }
  }

  /* 6-7. The provider, with tools. ---------------------------------------- */
  let provider: ChatProvider | null;
  try {
    provider = await selectProvider();
  } catch {
    provider = null;
  }
  if (!provider) return { reply: fixedMessage('noProvider', lang), source: 'unavailable' };

  let system = buildSystemPrompt({
    household: req.household ?? null,
    hasPhoto: !!req.attachments?.length,
    lang,
  });

  const messages: ChatMessage[] = [...history, { role: 'user', content: req.message }];
  const toolResults: { name: string; result: unknown }[] = [];
  const toolsCalled: string[] = [];

  /* THE HOUSEHOLD'S OWN FIGURES, RUN BEFORE THE MODEL GETS A TURN.

     The complaint this answers: the replies were generic. They read like a
     leaflet about Pakistani electricity rather than an answer about THIS bill,
     and the reason was structural rather than a prompting failure. The model
     was handed a sixty-token summary of the household and a list of tools, and
     everything specific - what their units actually cost, how close they are to
     a boundary, which appliance is eating the money - existed only if it chose
     to go and fetch it. Mid-conversation it often did not, and answered from
     the summary, which is exactly a generic answer.

     So the four questions almost every conversation turns on are answered
     before the model speaks, and the results go in front of it. It cannot now
     give a general answer to "why is my bill so high" while their own
     breakdown is sitting in its context.

     Two things fall out of this beyond the tone. Every figure here lands in
     `toolResults`, so the guard whitelists it and a reply quoting their own
     numbers stops being rejected - which was the other half of the "it did not
     answer me" complaint. And the model needs fewer tool round-trips, each of
     which was a full extra provider call, so the fatter system prompt is not
     the cost it looks like.

     Failures are silent on purpose. A household that skipped the appliance step
     has no breakdown, and that is a normal state, not an error. */
  /* Worked out BEFORE the preflight, because it changes what the preflight is
     allowed to put in front of the model. See the rankedActions exclusion
     below and the plan block further down. */
  const alreadyPlanning = history.some(
    (m) => m.role === 'user' && parseTargetBill(m.content) !== null,
  );
  const target = parseTargetBill(req.message, { alreadyPlanning });

  if (req.household) {
    const preflight: [string, Record<string, unknown>][] = [
      ['computeTariffCharges', {}],
      ['effectiveRate', {}],
      ['slabHeadroom', {}],
    ];
    if (req.household.inventory.length > 0) {
      preflight.push(['buildBreakdown', {}]);
      /* THE RANKED LIST IS WITHHELD ON A TARGET TURN.

         Measured live, twice. The planner returned three levers totalling
         Rs 32,079 against a Rs 23,000 gap, all of it correct and free of
         overlaps. The reply listed FIVE steps: the planner's three, plus two
         air conditioner swaps lifted from this list and placed at the top. It
         was offering to replace an air conditioner and to run the same one
         fewer hours, in one plan, and adding both savings to the total.

         Telling it not to was in the prompt and did not hold. So on a turn
         where a target has been named, the alternative list is not offered at
         all. Nothing is lost: the planner has already taken what it wants from
         the ranked actions, priced as `swap` levers with the overlaps removed. */
      if (target === null) preflight.push(['rankedActions', {}]);
    }
    if (req.household.hasTouMeter) {
      preflight.push(['touSplit', {}], ['peakHourWindows', {}]);
    }

    const ran: string[] = [];
    for (const [name, args] of preflight) {
      try {
        const result = executeTool(name, args, req.household);
        toolResults.push({ name, result });
        toolsCalled.push(name);
        ran.push(`${name}: ${JSON.stringify(result)}`);
      } catch {
        /* Not available for this household. The model is not told about the
           failure, because "buildBreakdown refused" is our word, not theirs. */
      }
    }

    /* "WHAT WOULD MY BILL BE WITHOUT SOLAR", answered before it is asked.

       A household with panels asks this almost immediately, and it is the one
       question the assistant kept failing: it would say the charge would
       "roughly double", or instruct the household to go and run a tool. Telling
       it harder to call computeTariffCharges at a different unit count did not
       stick, for the same reason planToTarget did not stick until the route ran
       it - a rule a model follows most of the time is a tendency, not a rule.

       So it is run here. The household's own consumption including what their
       roof supplied is already in the breakdown; putting that through the same
       tariff calculation gives the answer, and it lands in toolResults so the
       guard whitelists every figure in it. */
    const withSolar = toolResults.find((t) => t.name === 'buildBreakdown')?.result as
      | { unitsUsedIncludingSolar?: number | null; solarSelfConsumedKwh?: number }
      | undefined;
    const trueUse = withSolar?.unitsUsedIncludingSolar ?? null;
    if (trueUse && (withSolar?.solarSelfConsumedKwh ?? 0) > 0) {
      try {
        const noSolar = executeTool(
          'computeTariffCharges',
          { units: Math.round(trueUse) },
          req.household,
        );
        toolResults.push({ name: 'computeTariffCharges', result: noSolar });
        ran.push(
          `computeTariffCharges at ${Math.round(trueUse)} units — WHAT THEY WOULD PAY WITH NO ` +
            `SOLAR AT ALL, because that is everything they used before their panels covered ` +
            `part of it. This is the answer to "what would my bill be without solar". It is a ` +
            `tariff figure and carries the usual caveat: no GST, duty, surcharges or TV fee, so ` +
            `it is not a bill total. Say the number: ${JSON.stringify(noSolar)}`,
        );
      } catch {
        /* Falls back to the model calling it itself, which it may. */
      }
    }

    if (ran.length > 0) {
      system +=
        `\n\nTHEIR OWN FIGURES, ALREADY WORKED OUT\n\n` +
        `These came from the tools a moment ago, for THIS household, on THIS turn. ` +
        `They are yours to quote directly.\n\n` +
        `Answer from these where they contain the answer. A reply that could have been ` +
        `written for any household in Pakistan is a failed reply when this much is known ` +
        `about this one: name their appliance, their rate, their headroom.\n\n` +
        /* This paragraph is load-bearing and replaces one that said "do not go
           looking for a tool". That was written to stop redundant calls and was
           read as a ban: asked what their bill would be without solar, the model
           answered "I need YOU to call computeTariffCharges with 833 units and
           send me the result" - instructing the household to operate machinery
           only it can reach. Twice in one conversation. The rule it needed was
           about redundancy, never about permission. */
        `YOU STILL HAVE EVERY TOOL. This list saves you repeating a call, it does ` +
        `not take the tools away. If the answer is NOT here - a hypothetical, another ` +
        `unit count, a different target - call the tool that produces it, including the ` +
        `same tools again with different arguments. Never ask the household to call a ` +
        `tool, run a calculation, or send you a result: they are reading a chat window ` +
        `and cannot do any of those things. If you need a figure, fetch it.` +
        `\n\n${ran.join('\n\n')}`;
    }
  }

  /* THE TARGET PLAN, RUN BEFORE THE MODEL GETS A TURN.
     Asking the model to call planToTarget was not reliable. Mid-conversation it
     stopped calling tools at all and answered from memory - including one reply
     that asked the household for a bill total sitting in its own context - so
     the feature worked on the first question and failed on the follow-up.
     A question this specific should not depend on the model noticing. When the
     text names a target, the planner runs here and the finished plan is put in
     front of it. That also puts every figure into `toolResults`, so the reply
     quoting them survives the guard. */
  if (target !== null && req.household) {
    try {
      const plan = executeTool('planToTarget', { targetBillPkr: target }, req.household);
      toolResults.push({ name: 'planToTarget', result: plan });
      toolsCalled.push('planToTarget');

      /* THE PLAN IS RETURNED AS WRITTEN, WITHOUT ASKING THE MODEL.

         Three rounds of instruction failed here, the last one worst: it quoted
         the planner's total over a list of steps it had invented, which do not
         add up to it. A correct headline over fiction is the one outcome this
         whole layer exists to prevent, and the steps are the part a household
         actually acts on.

         So for the one question where the engine has already composed the
         answer, it is the answer. The model keeps every other turn, including
         follow-ups about this plan. See `renderTargetPlan`. */
      const written = renderTargetPlan(
        plan as Parameters<typeof renderTargetPlan>[0],
        lang,
      );
      if (written) {
        return {
          reply: written,
          source: 'template',
          usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
          toolsCalled,
          mood: moodFromToolResults(toolResults),
          figures: chips(
            { ok: true, reasons: [], offending: [], figures: extractFigures(written), untraced: [] },
            { derived: [...collectNumbers(plan)] },
            written,
          ),
        };
      }

      system +=
        `\n\nTHE PLAN FOR THIS TURN\n\nThey have named a target of Rs ${target} a month, so the ` +
        `planner has already been run for it and this is what it returned. Answer from this, and ` +
        `from nothing else. Its levers ARE the steps: read them out in order, all of them and only ` +
        `them, each with its own monthlySavingPkr. Do not add a step from anywhere, do not merge ` +
        `two, and do not drop one. The savings in that list are the only ones that add up to the ` +
        `total, because the overlaps between them have already been taken out.\n\n` +
        /* The transcript is also a source of steps, and it was being used as
           one. Having already suggested "run the air conditioner one hour
           less" earlier in the conversation, the reply put that back at the
           top of the plan and then added the planner's own hours lever for the
           same unit underneath it, so the household was told to cut the same
           air conditioner twice and the two savings were added together.
           Withholding the tool result does not withhold the conversation. */
        `ANYTHING YOU SUGGESTED EARLIER IN THIS CONVERSATION IS SUPERSEDED. The plan below was ` +
        `built for this target and the overlaps were removed against each other, not against what ` +
        `you said before. Do not carry a step over from an earlier answer, even one you are sure ` +
        `of, and do not repeat an appliance that already appears below.\n\n${JSON.stringify(plan)}`;
    } catch (e) {
      // A refusal here is informative rather than fatal - usually "I need the
      // bill total" - so it goes in as prose and the model asks for that one
      // field, which is the correct outcome.
      system +=
        `\n\nTHE PLAN FOR THIS TURN\n\nThey named a target of Rs ${target} a month and the planner ` +
        `could not run: ${e instanceof Error ? e.message : 'unavailable'}. Say exactly what is missing ` +
        `and ask for that one thing.`;
    }
  }
  /* THE LEVER ONLY A TIME-OF-USE HOUSEHOLD HAS.

     Moving the iron and the washing machine out of the peak window is money for
     nothing: the same units at the cheaper rate. It is in the prompt, and in
     one live run out of two the reply about saving money did not mention it at
     all. Householders on this meter are a minority and it is their single best
     free lever, so it is attached to the turn rather than left to chance. */
  if (req.household?.hasTouMeter) {
    system +=
      `\n\nTHEY ARE ON A TIME-OF-USE METER\n\nThis is the minority of households, and it gives ` +
      `them a lever nobody else has: the same units cost less outside the peak window. touSplit ` +
      `says what one moved unit is worth and peakHourWindows says when their peak is. If they ask ` +
      `anything about saving money, moving the heavy jobs out of peak belongs in the answer, in ` +
      `one line. It costs them nothing, which is what makes it worth saying.`;
  }

  /* RULE 3, MADE STRUCTURAL.

     A household whose net-metering agreement predates the net-billing cutover
     keeps a buyback rate nobody can get today, and touching the system forfeits
     it permanently. That is the single most expensive thing this assistant can
     fail to mention, and it failed to mention it in two live runs out of two:
     asked whether to add panels, it priced the expansion, recommended it, and
     said nothing about what the recommendation would cost them.

     The prompt rule stayed in, but it is backed here. When the household has a
     pre-cutover grid-tied agreement, the reminder is attached to the turn
     itself rather than left to be remembered. */
  const existing = req.household?.household.existingSystem;
  const agreement = existing?.agreementDate;
  if (
    agreement &&
    (existing?.path ?? 'grid_tied') === 'grid_tied' &&
    agreement < NET_BILLING_START
  ) {
    system +=
      `\n\nTHEIR OLD BUYBACK RATE\n\nThis household signed a net metering agreement on ` +
      `${agreement}, before the rules changed on ${NET_BILLING_START}, so they are still paid the ` +
      `old rate for every unit they sell back. Adding panels or changing the system counts as a ` +
      `material modification and moves them onto today's much lower rate, permanently. If your ` +
      `answer touches adding panels or changing the system at all, including advising against it, ` +
      `say this in one short line. Do not write a paragraph about it.`;
  }

  let inputTokens = 0;
  let outputTokens = 0;
  let text: string | null = null;
  let refused = false;

  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const res = await provider.complete({
        system,
        messages,
        tools: TOOL_DECLARATIONS,
        ...(round === 0 && req.attachments?.length ? { attachments: req.attachments } : {}),
      });
      inputTokens += res.usage.inputTokens;
      outputTokens += res.usage.outputTokens;

      if (res.refused) {
        refused = true;
        break;
      }
      if (res.toolCalls.length === 0) {
        text = res.text;
        break;
      }
      if (res.text) messages.push({ role: 'assistant', content: res.text });

      for (const call of res.toolCalls) {
        toolsCalled.push(call.name);
        let payload: unknown;
        try {
          payload = executeTool(call.name, call.args, req.household ?? emptyContext());
          toolResults.push({ name: call.name, result: payload });
        } catch (e) {
          // An engine refusal reaches the model as a plain sentence. These are
          // cases where the notified rules or the household's own inputs do not
          // settle the answer, and saying so is the correct output.
          payload = {
            error: e instanceof ToolError || e instanceof Error ? e.message : 'Tool failed.',
          };
        }
        messages.push({
          role: 'tool',
          content: JSON.stringify(payload),
          toolName: call.name,
        });
      }
    }
  } catch (e) {
    console.error('[wattlas-chat] provider error', e);
    return { reply: fixedMessage('formFallback', lang), source: 'error', exhausted: true };
  }

  const results = toolResults.map((t) => t.result);
  const mood = results.length
    ? moodFromToolResults(results, { monthlyUnits: req.household?.household.monthlyUnits ?? null })
    : 'rest';

  const usageNow = () => {
    const costUsd = costPerCall({ inputTokens, outputTokens });
    return { inputTokens, outputTokens, costUsd };
  };

  const template = () => ({
    reply: templateFromToolResults(toolResults, lang).text,
    source: 'template' as const,
    usage: usageNow(),
    toolsCalled,
    mood,
  });

  if (refused || !text) return template();

  /* 8. The guard. --------------------------------------------------------- */
  const allowed = buildAllowed({
    config,
    userMessages,
    assistantMessages,
    ...(req.household ? { contextNumbers: contextNumbers(req.household) } : {}),
    toolResults: results,
    ...(req.printed ? { printed: req.printed } : {}),
    solarToolCalled: toolResults.some(
      (t) => PAYBACK_TOOLS.has(t.name) && hasPaybackField(t.result),
    ),
    solarPaybackToolCalled: toolResults.some(
      (t) => SOLAR_TOOLS.has(t.name) && hasPaybackField(t.result),
    ),
    ...(req.household ? { hasTouMeter: req.household.hasTouMeter } : {}),
    hasImage: !!req.attachments?.length,
  });
  /* WHAT EACH BUCKET ACTUALLY MEANS.

     All three of the first bucket's old contents were wrong together. `config`
     is the notified tariff and the market price list; `fromUser` is whatever
     the reader has typed, including a target bill they invented. Calling any
     of that "measured" made the word mean "allowed to be said", and the reader
     saw a target of their own invention labelled as though it had been read
     off their meter.

     Measured now means the one thing it says: read off the document they
     uploaded. */
  const buckets = {
    measured: [...(req.printed ?? [])],
    // A slab rate is a fact about the Schedule of Tariff, which is exactly what
    // the form calls `derived` - "calculated from the notified tariff".
    derived: [...config],
    // Figures re-quoted from earlier replies land here when nothing this turn
    // also produced them. "Estimated" is the humble end of the scale, and
    // underclaiming a derived figure is the acceptable direction to be wrong in.
    estimated: [...(allowed.fromHistory ?? [])],
    synthetic: [] as number[],
    stated: [...allowed.fromUser],
  };
  for (const t of toolResults) {
    buckets[provenanceOf(t.name, t.result)].push(...withPercentForms(collectNumbers(t.result)));
  }

  /* 8. The guard, and ONE chance to put it right. --------------------------
     A rejected reply used to go straight to the template, which is built from
     the tool results and is always true but reads like a receipt. That was the
     single biggest source of "it did not answer me": one unwhitelisted figure -
     often the model doing arithmetic it was asked not to do - threw away an
     otherwise good three sentences and replaced them with a stub.
     So the model is told exactly which figures failed and asked for the same
     answer without them. It keeps the reply that passes. The whitelist is
     unchanged and the second reply is checked exactly as hard as the first, so
     this buys helpfulness without moving the line: a retry that also fails
     still lands on the template. */
  let guard = guardReply(text, allowed);
  const leaked = PLUMBING.test(text);
  if (leaked || (!guard.ok && guard.reasons.includes('implausible_figure'))) {
    const correction = leaked
      ? 'That reply talks about tools, or asks the household to run one. They are reading a ' +
        'chat window: they cannot call anything, and being asked to is the most broken this can ' +
        'look. YOU have the tools. Call whatever you need - including a tool you have already ' +
        'called, with different arguments - and then answer with the figure. Say the same thing ' +
        'again with the number in it and no mention of tools.'
      : `These are not numbers anyone could mean: ${guard.offending
          .map((f) => f.raw)
          .join(', ')}. Check them and say the same thing again. If the figure ` +
        `comes from a tool, call it; if it was a slip, drop it and make the point in words.`;
    messages.push({ role: 'assistant', content: text });
    messages.push({
      role: 'user',
      content: `${correction} Do not apologise and do not mention this correction - the household never saw the first answer.`,
    });
    try {
      const res = await provider.complete({ system, messages, tools: TOOL_DECLARATIONS });
      inputTokens += res.usage.inputTokens;
      outputTokens += res.usage.outputTokens;
      if (res.text && !res.refused && !PLUMBING.test(res.text)) {
        const second = guardReply(res.text, allowed);
        if (second.ok) {
          text = res.text;
          guard = second;
        }
      }
    } catch (e) {
      // The first answer is already unusable, so a failed retry costs nothing
      // beyond the call. Fall through to the template.
      console.warn('[wattlas-chat] guard retry failed', e);
    }
  }

  /* 9. Cost, logged and counted, before anything is returned. ------------- */
  const usage = usageNow();
  await recordSpend(usage.costUsd);
  console.info(
    `[wattlas-chat] ${provider.name} in=${inputTokens} out=${outputTokens} ` +
      `cost=$${usage.costUsd.toFixed(5)} tools=${toolsCalled.join(',') || 'none'}`,
  );

  if (PLUMBING.test(text)) {
    // The retry did not fix it, or there was no retry budget. Anything is
    // better than handing someone an instruction to call a function.
    console.warn(`[wattlas-chat] PLUMBING LEAKED, falling back :: ${text.slice(0, 500)}`);
    return { ...template(), usage, guard };
  }

  if (!guard.ok) {
    console.warn(
      `[wattlas-chat] GUARD REJECTED (${guard.reasons.join(', ')}) ` +
        `figures=[${guard.offending.map((f) => f.raw).join(', ')}] :: ${text.slice(0, 1500)}`,
    );
    return { ...template(), usage, guard };
  }

  // Tidied AFTER the guard, so what was checked is what the guard saw.
  // Removing markers cannot turn a checked figure into an unchecked one.
  return {
    reply: tidyMarkup(text),
    source: 'model',
    guard,
    usage,
    toolsCalled,
    mood,
    figures: chips(guard, buckets, text),
  };
}

/**
 * Turn the guard's figure list into the chips the transcript renders.
 *
 * A figure that matched nothing cannot get here - the guard would have rejected
 * the reply - so anything unlabelled is a bare integer or a year, which needs
 * no chip because it is not a claim about money or energy.
 */
/**
 * Which figures in a reply get a provenance chip, and what it says.
 *
 * A chip is a claim about where a number came from, and a wrong one is worse
 * than none: the whole reason a household is asked to trust a figure here is
 * that the label beside it is honest. Two ways it was lying.
 *
 * SMALL BARE NUMBERS. A number with no unit marker is usually a count, an
 * ordinal or an hour - "1.5 ton", "16 hours a day", "0.8 hours" - and it is not
 * a claim about anything. It also collides with something in the config often
 * enough that whichever bucket it lands in is arbitrary. The rule was already
 * here but tested `Number.isInteger`, so it caught "16 hours" and let
 * "1.5measured ton" and "0.8measured hours" straight through.
 *
 * RANGES. "pays back in 6 to 12 months" is ONE claim, and labelling the two
 * ends from different buckets produced "6derived to 12measured months" - which
 * says the same sentence is two different kinds of fact. The second half of a
 * range now inherits the first half's label.
 */
function chips(
  guard: GuardResult,
  buckets: Partial<Record<FigureProvenance, readonly number[]>>,
  text: string,
): readonly LabelledFigure[] {
  const filled = {
    measured: buckets.measured ?? [],
    derived: buckets.derived ?? [],
    estimated: buckets.estimated ?? [],
    synthetic: buckets.synthetic ?? [],
    stated: buckets.stated ?? [],
  };

  const labelled = [...labelFigures(guard.figures, filled)];

  /* Carry the first half of a range across the join. `figures` is in document
     order, so "between" is the text from the end of one to the start of the
     next. */
  for (let i = 1; i < labelled.length; i++) {
    const prev = labelled[i - 1]!.figure;
    const here = labelled[i]!.figure;
    const between = text.slice(prev.index + prev.raw.length, here.index);
    if (RANGE_JOIN.test(between)) {
      labelled[i] = { figure: here, provenance: labelled[i - 1]!.provenance };
    }
  }

  return labelled
    .filter(({ figure }) => !(figure.unit === null && Math.abs(figure.value) <= 24))
    .map(({ figure, provenance }) => ({ raw: figure.raw, provenance }));
}

/**
 * A household we know nothing about.
 *
 * Every tool that needs real values will throw a `ToolError` against this, and
 * the model will be told what is missing. That is better than refusing to call
 * tools at all, because the error names the field to ask for.
 */
function emptyContext(): HouseholdContext {
  return {
    source: 'chat',
    capturedAt: new Date().toISOString(),
    household: {
      city: 'Lahore',
      monthlyUnits: 0,
      status: 'unprotected',
      sanctionedLoadKw: 0,
      occupancy: 'someone_home',
      connectionPhase: 'unknown',
    },
    // Nothing here came from anyone.
    assumed: ['monthlyUnits', 'sanctionedLoadKw', 'city', 'status', 'occupancy',
      'connectionPhase', 'billMonth'],
    billMonth: 1,
    billAmountPkr: null,
    inventory: [],
    hasTouMeter: false,
    daysElapsed: null,
  };
}
