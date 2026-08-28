/**
 * OpenAI-compatible adapter, over plain `fetch`.
 *
 * One adapter, many providers. The `/chat/completions` shape is spoken by
 * OpenAI, OpenRouter, Groq, DeepSeek, Together and most local runtimes, so
 * pointing `CHAT_BASE_URL` somewhere else is the whole migration. That is the
 * point: if one payment method is refused, another is a line of env away.
 *
 * No SDK on purpose. A second vendor SDK would double the dependency surface
 * for a request shape that fits on one screen.
 */

import type {
  ChatProvider,
  CompletionRequest,
  CompletionResult,
} from '../provider';
import { PDF_MEDIA_TYPE, ProviderError } from '../provider';

const MAX_TOKENS = 1024;

interface WireMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | unknown[];
}

function toWireMessages(req: CompletionRequest): WireMessage[] {
  const out: WireMessage[] = [{ role: 'system', content: req.system }];
  for (const m of req.messages) {
    if (m.role === 'assistant') out.push({ role: 'assistant', content: m.content });
    else if (m.role === 'tool') {
      // Folded into a user turn rather than sent as a `tool` role message.
      // A real `tool` message must be preceded by an assistant turn carrying
      // the matching tool_call id, and reconstructing that pairing buys
      // nothing here: the guard whitelists numbers from the tool results
      // themselves, not from the transcript envelope.
      out.push({ role: 'user', content: `Result of ${m.toolName ?? 'tool'}:\n${m.content}` });
    } else out.push({ role: 'user', content: m.content });
  }

  /* Pictures only. A PDF wrapped in an `image_url` is not a document, it is a
     data URL this endpoint cannot decode, so it is dropped here and the route
     never offers the upload in the first place - see `supportsPdf` below. */
  const pictures = (req.attachments ?? []).filter((a) => a.mediaType !== PDF_MEDIA_TYPE);
  if (pictures.length) {
    const parts: unknown[] = pictures.map((img) => ({
      type: 'image_url',
      image_url: { url: `data:${img.mediaType};base64,${img.base64}` },
    }));
    const last = out[out.length - 1];
    if (last && last.role === 'user' && typeof last.content === 'string') {
      parts.push({ type: 'text', text: last.content });
      out[out.length - 1] = { role: 'user', content: parts };
    } else {
      out.push({ role: 'user', content: parts });
    }
  }
  return out;
}

export function openAiCompatibleProvider(): ChatProvider {
  const model = process.env.CHAT_MODEL?.trim() || 'gpt-4o-mini';
  const base = (process.env.CHAT_BASE_URL?.trim() || 'https://api.openai.com/v1').replace(
    /\/+$/,
    '',
  );

  return {
    name: `openai-compatible:${model}`,
    supportsVision: process.env.CHAT_VISION !== 'off',
    /* Chat Completions has no document block. Anything that can read a PDF
       behind this shim would need its own handling, so this stays false and
       the upload control does not offer PDFs when it is the active provider. */
    supportsPdf: false,

    async complete(req: CompletionRequest): Promise<CompletionResult> {
      const apiKey = process.env.CHAT_API_KEY?.trim();
      if (!apiKey) throw new ProviderError('CHAT_API_KEY is not set.');

      const body: Record<string, unknown> = {
        model,
        max_tokens: MAX_TOKENS,
        messages: toWireMessages(req),
      };
      if (req.tools.length) {
        body.tools = req.tools.map((t) => ({
          type: 'function',
          function: { name: t.name, description: t.description, parameters: t.parameters },
        }));
        body.tool_choice = 'auto';
      }
      if (req.jsonSchema) {
        body.response_format = {
          type: 'json_schema',
          json_schema: {
            name: req.jsonSchema.name,
            schema: req.jsonSchema.schema,
            strict: true,
          },
        };
      }

      let raw: Response;
      try {
        raw = await fetch(`${base}/chat/completions`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify(body),
        });
      } catch (e) {
        throw new ProviderError(e instanceof Error ? e.message : 'Network error.');
      }

      if (!raw.ok) {
        const text = await raw.text().catch(() => '');
        throw new ProviderError(text.slice(0, 300) || `HTTP ${raw.status}`, raw.status);
      }

      const json = (await raw.json()) as {
        choices?: {
          finish_reason?: string;
          message?: {
            content?: string | null;
            refusal?: string | null;
            tool_calls?: { function?: { name?: string; arguments?: string } }[];
          };
        }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };

      const choice = json.choices?.[0];
      const usage = {
        inputTokens: json.usage?.prompt_tokens ?? 0,
        outputTokens: json.usage?.completion_tokens ?? 0,
      };

      if (choice?.message?.refusal) {
        return { text: null, toolCalls: [], usage, refused: true };
      }

      const toolCalls: { name: string; args: unknown }[] = [];
      for (const call of choice?.message?.tool_calls ?? []) {
        const name = call.function?.name;
        if (!name) continue;
        let args: unknown = {};
        try {
          args = JSON.parse(call.function?.arguments || '{}');
        } catch {
          // A tool call we cannot parse is a tool call we do not make. Dropping
          // it lets the turn continue without arguments we invented.
          continue;
        }
        toolCalls.push({ name, args });
      }

      const text = choice?.message?.content?.trim() || null;
      return { text, toolCalls, usage };
    },
  };
}
