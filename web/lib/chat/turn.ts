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

import { buildAllowed, collectNumbers, guardReply, labelFigures, withPercentForms } from './guard';
import type { FigureProvenance, GuardResult } from './guard';
import { configNumbers } from './configNumbers';
import {
  FORM_FALLBACK,
  NO_PROVIDER_MESSAGE,
  TURN_CAP_MESSAGE,
  stripMarkdown,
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
function provenanceOf(name: string, result: unknown): FigureProvenance {
  const seen = findProvenance(result);
  if (seen) return seen;
  return SOLAR_TOOLS.has(name) ? 'estimated' : 'derived';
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

  /* 1-3. The three caps, cheapest first. ---------------------------------- */
  const rate = await checkRateLimit(req.ip);
  if (!rate.allowed) return { reply: FORM_FALLBACK, source: 'limit', exhausted: true, mood: moodFromSource('limit') };

  const spend = await checkSpendCap();
  if (!spend.allowed) return { reply: FORM_FALLBACK, source: 'limit', exhausted: true, mood: moodFromSource('limit') };

  const turnsSoFar = history.filter((m) => m.role === 'user').length;
  if (!checkTurnCap(turnsSoFar).allowed) {
    return { reply: TURN_CAP_MESSAGE, source: 'limit', exhausted: true, mood: moodFromSource('limit') };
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
        figures: chips(guard, { measured: [...config, ...allowed.fromUser] }),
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
  if (!provider) return { reply: NO_PROVIDER_MESSAGE, source: 'unavailable' };

  let system = buildSystemPrompt({
    household: req.household ?? null,
    hasPhoto: !!req.attachments?.length,
  });

  const messages: ChatMessage[] = [...history, { role: 'user', content: req.message }];
  const toolResults: { name: string; result: unknown }[] = [];
  const toolsCalled: string[] = [];

  /* THE TARGET PLAN, RUN BEFORE THE MODEL GETS A TURN.
     Asking the model to call planToTarget was not reliable. Mid-conversation it
     stopped calling tools at all and answered from memory - including one reply
     that asked the household for a bill total sitting in its own context - so
     the feature worked on the first question and failed on the follow-up.
     A question this specific should not depend on the model noticing. When the
     text names a target, the planner runs here and the finished plan is put in
     front of it. That also puts every figure into `toolResults`, so the reply
     quoting them survives the guard. */
  const alreadyPlanning = history.some(
    (m) => m.role === 'user' && parseTargetBill(m.content) !== null,
  );
  const target = parseTargetBill(req.message, { alreadyPlanning });
  if (target !== null && req.household) {
    try {
      const plan = executeTool('planToTarget', { targetBillPkr: target }, req.household);
      toolResults.push({ name: 'planToTarget', result: plan });
      toolsCalled.push('planToTarget');
      system +=
        `\n\nTHE PLAN FOR THIS TURN\n\nThey have named a target of Rs ${target} a month, so the ` +
        `planner has already been run for it and this is what it returned. Answer from this. Every ` +
        `figure you need is in it; none of them are yours to work out, and you must not ask them for ` +
        `anything it already contains.\n\n${JSON.stringify(plan)}`;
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
    return { reply: FORM_FALLBACK, source: 'error', exhausted: true };
  }

  /* 9. Cost, logged and counted, before anything is returned. ------------- */
  const costUsd = costPerCall({ inputTokens, outputTokens });
  await recordSpend(costUsd);
  const usage = { inputTokens, outputTokens, costUsd };
  console.info(
    `[wattlas-chat] ${provider.name} in=${inputTokens} out=${outputTokens} ` +
      `cost=$${costUsd.toFixed(5)} tools=${toolsCalled.join(',') || 'none'}`,
  );

  const results = toolResults.map((t) => t.result);
  const mood = results.length
    ? moodFromToolResults(results, { monthlyUnits: req.household?.household.monthlyUnits ?? null })
    : 'rest';

  const template = () => ({
    reply: templateFromToolResults(toolResults).text,
    source: 'template' as const,
    usage,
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
    solarToolCalled: toolsCalled.some((n) => PAYBACK_TOOLS.has(n)),
    ...(req.household ? { hasTouMeter: req.household.hasTouMeter } : {}),
  });
  const buckets = {
    measured: [...config, ...allowed.fromUser, ...(req.printed ?? [])],
    derived: [] as number[],
    // Figures re-quoted from earlier replies land here when nothing this turn
    // also produced them. `labelFigures` checks measured first, so a figure
    // that is both (their own 451, say) keeps its measured chip; for the rest,
    // "estimated" is the humble end of the scale, and underclaiming a derived
    // figure is the acceptable direction to be wrong in.
    estimated: [...(allowed.fromHistory ?? [])],
    synthetic: [] as number[],
  };
  for (const t of toolResults) {
    buckets[provenanceOf(t.name, t.result)].push(...withPercentForms(collectNumbers(t.result)));
  }

  const guard = guardReply(text, allowed);
  if (!guard.ok) {
    console.warn(
      `[wattlas-chat] GUARD REJECTED (${guard.reasons.join(', ')}) ` +
        `figures=[${guard.offending.map((f) => f.raw).join(', ')}] :: ${text.slice(0, 1500)}`,
    );
    return { ...template(), guard };
  }

  // Stripped AFTER the guard, so what was checked is what the guard saw.
  // Removing markers cannot turn a checked figure into an unchecked one.
  return {
    reply: stripMarkdown(text),
    source: 'model',
    guard,
    usage,
    toolsCalled,
    mood,
    figures: chips(guard, buckets),
  };
}

/**
 * Turn the guard's figure list into the chips the transcript renders.
 *
 * A figure that matched nothing cannot get here - the guard would have rejected
 * the reply - so anything unlabelled is a bare integer or a year, which needs
 * no chip because it is not a claim about money or energy.
 */
function chips(
  guard: GuardResult,
  buckets: Partial<Record<FigureProvenance, readonly number[]>>,
): readonly LabelledFigure[] {
  const filled = {
    measured: buckets.measured ?? [],
    derived: buckets.derived ?? [],
    estimated: buckets.estimated ?? [],
    synthetic: buckets.synthetic ?? [],
  };
  // Bare small integers get no chip. They are list positions, counts and hours
  // - "1.", "you have 4", "12 hours a day" - and badging every one of them
  // buries the figures that are actually claims about money under noise. Worse,
  // a small integer collides with something in the config often enough that the
  // badge it gets is arbitrary.
  return labelFigures(guard.figures, filled)
    .filter(
      ({ figure }) =>
        !(figure.unit === null && Number.isInteger(figure.value) && figure.value <= 24),
    )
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
    billMonth: 1,
    billAmountPkr: null,
    inventory: [],
    hasTouMeter: false,
    daysElapsed: null,
  };
}
