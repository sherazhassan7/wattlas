/**
 * Wattlas Bill Assistant - chat provider abstraction.
 *
 * WHY THIS EXISTS. Getting a working payment method onto any single AI provider
 * from Pakistan is genuinely uncertain. If one refuses the card, the chat layer
 * must be a config change away from another, not a rewrite. So there is exactly
 * one interface, at least two adapters behind it, and nothing downstream of
 * this file - not the router, not the guard, not the route handler - imports a
 * vendor SDK or knows which provider is live.
 *
 * PRICES AND MODEL IDS ARE NOT IN THIS FILE. Both move, and a hardcoded price
 * table written from memory is a wrong invoice waiting to happen. Read them
 * from the environment; see `costPerCall` below and `.env.example`.
 */

/** One turn in the conversation, as the chat layer sees it. */
export interface ChatMessage {
  readonly role: 'user' | 'assistant' | 'tool';
  readonly content: string;
  /** Set on `tool` messages: which call this is the result of. */
  readonly toolCallId?: string;
  /** Set on `tool` messages: which tool produced it. */
  readonly toolName?: string;
}

/** A JSON Schema object describing one tool's arguments. */
export interface ToolSchema {
  readonly type: 'object';
  readonly properties: Record<string, unknown>;
  readonly required?: readonly string[];
  readonly additionalProperties?: boolean;
}

export interface ToolDeclaration {
  readonly name: string;
  /**
   * What the function does AND, in one line, what it must not be used for.
   * The second half is not decoration: a model that knows `computeTariffCharges`
   * excludes taxes will not offer its output as a bill total.
   */
  readonly description: string;
  readonly parameters: ToolSchema;
}

/**
 * A file the household attached to a request.
 *
 * Called an attachment rather than an image because it is no longer always one:
 * a bill arrives as a photograph or as the PDF the DISCO emailed, and those
 * take different content blocks on the way out. Naming it `images` and putting
 * a PDF in it would have been a lie the OpenAI-compatible provider believed -
 * it wraps every entry in an `image_url`, which would have sent a PDF as a
 * broken picture instead of failing honestly.
 */
export interface ChatAttachment {
  /** image/jpeg, image/png, image/webp, or application/pdf. */
  readonly mediaType: string;
  readonly base64: string;
}

export const PDF_MEDIA_TYPE = 'application/pdf';

export function isPdf(a: ChatAttachment): boolean {
  return a.mediaType === PDF_MEDIA_TYPE;
}

export interface CompletionRequest {
  readonly system: string;
  readonly messages: readonly ChatMessage[];
  readonly tools: readonly ToolDeclaration[];
  readonly attachments?: readonly ChatAttachment[];
  /** Force JSON out. Used by the photo extractor, never by the chat. */
  readonly jsonSchema?: { readonly name: string; readonly schema: unknown };
}

export interface CompletionResult {
  readonly text: string | null;
  readonly toolCalls: readonly { readonly name: string; readonly args: unknown }[];
  readonly usage: { readonly inputTokens: number; readonly outputTokens: number };
  /**
   * True when the provider's own safety layer declined. Distinct from an error:
   * the request succeeded and the answer is "no". The route turns this into the
   * form fallback rather than retrying.
   */
  readonly refused?: boolean;
}

export interface ChatProvider {
  readonly name: string;
  readonly supportsVision: boolean;
  /**
   * True when this provider can be handed a PDF as a document.
   *
   * Separate from `supportsVision` because they are separate capabilities and
   * conflating them would offer a PDF upload to a provider that can only take
   * pictures. A provider that cannot do this must say so rather than accept the
   * bytes and fail somewhere less legible.
   */
  readonly supportsPdf: boolean;
  complete(req: CompletionRequest): Promise<CompletionResult>;
}

/** Thrown when the provider is unreachable, unconfigured, or errors. */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

/* -------------------------------------------------------------------------- */
/* Cost                                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Cost of one call in USD, from env rates.
 *
 * Deliberately returns 0 when the rates are unset rather than guessing. A zero
 * here shows up in the log as "cost unknown", which is honest; a made-up price
 * would silently mis-count against the daily cap.
 */
export function costPerCall(usage: {
  inputTokens: number;
  outputTokens: number;
}): number {
  const inRate = Number(process.env.CHAT_INPUT_COST_PER_MTOK ?? '');
  const outRate = Number(process.env.CHAT_OUTPUT_COST_PER_MTOK ?? '');
  if (!Number.isFinite(inRate) || !Number.isFinite(outRate)) return 0;
  return (usage.inputTokens * inRate + usage.outputTokens * outRate) / 1_000_000;
}

export function pricingConfigured(): boolean {
  return (
    Number.isFinite(Number(process.env.CHAT_INPUT_COST_PER_MTOK ?? '')) &&
    Number.isFinite(Number(process.env.CHAT_OUTPUT_COST_PER_MTOK ?? ''))
  );
}

/* -------------------------------------------------------------------------- */
/* Selection                                                                   */
/* -------------------------------------------------------------------------- */

let override: ChatProvider | null = null;

/** Test seam. The red-team suite drives a scripted provider through this. */
export function setProvider(p: ChatProvider | null): void {
  override = p;
}

/**
 * The live provider, chosen by `CHAT_PROVIDER`.
 *
 * Returns null rather than throwing when nothing is configured. A missing key
 * is a normal state for this product - the form still works, and the chat page
 * says so - not an exception the route has to catch.
 */
export async function selectProvider(): Promise<ChatProvider | null> {
  if (override) return override;
  const name = (process.env.CHAT_PROVIDER ?? '').trim().toLowerCase();
  if (!name || name === 'none') return null;
  if (name === 'anthropic') {
    const { anthropicProvider } = await import('./providers/anthropic');
    return anthropicProvider();
  }
  if (name === 'openai' || name === 'openai_compatible') {
    const { openAiCompatibleProvider } = await import('./providers/openaiCompatible');
    return openAiCompatibleProvider();
  }
  throw new ProviderError(`Unknown CHAT_PROVIDER "${name}".`);
}
