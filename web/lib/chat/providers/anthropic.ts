/**
 * Anthropic adapter.
 *
 * The only file in the chat layer allowed to know this vendor exists. It
 * translates the neutral `CompletionRequest` into a Messages API call and
 * translates the answer back. Nothing here leaks upward.
 */

import Anthropic from '@anthropic-ai/sdk';

import type {
  ChatProvider,
  CompletionRequest,
  CompletionResult,
} from '../provider';
import { PDF_MEDIA_TYPE, ProviderError } from '../provider';

/**
 * The default model is the cheapest one that can do this job.
 *
 * This is a consumer tool serving households at volume in Pakistan, and the
 * work the model actually does here is narrow: pick a tool, read its result,
 * write two plain sentences. Every figure comes from the engine and every reply
 * passes the guard, so the model is never the thing being trusted with a
 * number. Paying frontier prices for orchestration would be paying for
 * capability the architecture deliberately does not use.
 *
 * Override with CHAT_MODEL when a specific conversation needs more. If you do,
 * check the effort note below first.
 */
const DEFAULT_MODEL = 'claude-haiku-4-5';

/**
 * `output_config.effort` is not universal, and sending it where it is not
 * supported is a 400 rather than a silently ignored field.
 *
 * It exists on the Opus line, on Sonnet 5 and 4.6, and on Fable and Mythos. It
 * does NOT exist on Haiku 4.5 - the default above - or on Sonnet 4.5. So the
 * request is built from what the configured model actually accepts, and an
 * unrecognised model id is treated as not supporting it: the cost of guessing
 * wrong that way is a slightly dearer call, and the cost of guessing wrong the
 * other way is every request failing.
 */
export function supportsEffort(model: string): boolean {
  return (
    /^claude-opus-/.test(model) ||
    /^claude-sonnet-5/.test(model) ||
    /^claude-sonnet-4-6/.test(model) ||
    /^claude-fable-/.test(model) ||
    /^claude-mythos-/.test(model)
  );
}

/**
 * Held at 'low' on models that have it.
 *
 * The cheaper-looking option on a thinking model is to disable thinking
 * outright, and it is a trap for a tool-calling layer: with thinking disabled
 * the model can write a tool call into its visible text instead of emitting a
 * real call. The turn then succeeds, the tool never runs, and the guard sees
 * prose full of numbers no tool produced. Low effort gets most of the saving
 * with none of that. Haiku does not think by default, which is its normal mode
 * rather than an opt-out, and does not carry that failure.
 */
const EFFORT = 'low';

/** Room for a short answer, plus thinking on the models that do it. */
const MAX_TOKENS = 4096;

function client(): Anthropic {
  // CHAT_API_KEY is the provider-neutral name the rest of the layer uses, but
  // ANTHROPIC_API_KEY is what this vendor's own SDK and every published
  // walkthrough call it. Accepting both means following any set of instructions
  // gets you a working key rather than a "not set" error that names a variable
  // you were never told about.
  const apiKey = (process.env.CHAT_API_KEY || process.env.ANTHROPIC_API_KEY)?.trim();
  if (!apiKey) {
    throw new ProviderError('Neither CHAT_API_KEY nor ANTHROPIC_API_KEY is set.');
  }
  const baseURL = process.env.CHAT_BASE_URL?.trim();
  return new Anthropic({ apiKey, ...(baseURL ? { baseURL } : {}) });
}

/**
 * Tool results go back as plain user turns rather than `tool_result` blocks.
 *
 * This costs a little fidelity and buys a lot: the same message list works
 * unchanged on an OpenAI-compatible endpoint, so the orchestration code above
 * has one shape to reason about instead of two. The guard whitelists numbers
 * from the tool RESULTS, not from the transcript, so nothing about safety
 * depends on which envelope carried them.
 */
/* Exported for the test that a PDF leaves here as a document block and never as
   an image one. That distinction is invisible until an upload silently fails,
   which is exactly the kind of thing worth pinning down. */
export function toApiMessages(req: CompletionRequest): Anthropic.MessageParam[] {
  const out: Anthropic.MessageParam[] = [];
  for (const m of req.messages) {
    if (m.role === 'assistant') {
      out.push({ role: 'assistant', content: m.content });
    } else if (m.role === 'tool') {
      out.push({
        role: 'user',
        content: `Result of ${m.toolName ?? 'tool'}:\n${m.content}`,
      });
    } else {
      out.push({ role: 'user', content: m.content });
    }
  }

  if (req.attachments?.length) {
    /* A photograph and a PDF take different content blocks. A DISCO's emailed
       bill is a text PDF, so this path reads the actual characters rather than
       a rendering of them, which is both cheaper and more accurate than asking
       the model to squint at a phone snap. */
    const blocks: Anthropic.ContentBlockParam[] = req.attachments.map((file) =>
      file.mediaType === PDF_MEDIA_TYPE
        ? {
            type: 'document',
            source: {
              type: 'base64',
              media_type: 'application/pdf',
              data: file.base64,
            },
          }
        : {
            type: 'image',
            source: {
              type: 'base64',
              media_type: file.mediaType as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif',
              data: file.base64,
            },
          },
    );
    const last = out[out.length - 1];
    if (last && last.role === 'user' && typeof last.content === 'string') {
      out[out.length - 1] = {
        role: 'user',
        content: [...blocks, { type: 'text', text: last.content }],
      };
    } else {
      out.push({ role: 'user', content: blocks });
    }
  }

  if (out.length === 0 || out[0].role !== 'user') {
    out.unshift({ role: 'user', content: '.' });
  }
  return out;
}

export function anthropicProvider(): ChatProvider {
  const model = process.env.CHAT_MODEL?.trim() || DEFAULT_MODEL;
  const effort = supportsEffort(model);

  return {
    name: `anthropic:${model}`,
    supportsVision: true,
    supportsPdf: true,

    async complete(req: CompletionRequest): Promise<CompletionResult> {
      const tools: Anthropic.Tool[] = req.tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters as Anthropic.Tool.InputSchema,
      }));

      let res: Anthropic.Message;
      try {
        res = await client().messages.create({
          model,
          max_tokens: MAX_TOKENS,
          system: req.system,
          messages: toApiMessages(req),
          ...(tools.length ? { tools } : {}),
          // Omitted entirely when it would be empty, rather than sent as `{}`.
          ...(effort || req.jsonSchema
            ? {
                output_config: {
                  ...(effort ? { effort: EFFORT } : {}),
                  ...(req.jsonSchema
                    ? {
                        format: {
                          type: 'json_schema' as const,
                          schema: req.jsonSchema.schema,
                        },
                      }
                    : {}),
                },
              }
            : {}),
        } as Anthropic.MessageCreateParamsNonStreaming);
      } catch (e) {
        if (e instanceof Anthropic.APIError) {
          throw new ProviderError(e.message, e.status);
        }
        throw new ProviderError(e instanceof Error ? e.message : 'Provider call failed.');
      }

      const usage = {
        inputTokens: res.usage?.input_tokens ?? 0,
        outputTokens: res.usage?.output_tokens ?? 0,
      };

      // Check the stop reason BEFORE reading content. On a refusal the content
      // array is empty or partial, and indexing it blindly is how a refusal
      // turns into a crash.
      if (res.stop_reason === 'refusal') {
        return { text: null, toolCalls: [], usage, refused: true };
      }

      const texts: string[] = [];
      const toolCalls: { name: string; args: unknown }[] = [];
      for (const block of res.content) {
        if (block.type === 'text') texts.push(block.text);
        else if (block.type === 'tool_use') {
          toolCalls.push({ name: block.name, args: block.input });
        }
      }

      return {
        text: texts.length ? texts.join('\n').trim() : null,
        toolCalls,
        usage,
      };
    },
  };
}
