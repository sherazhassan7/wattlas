import { describe, expect, it } from 'vitest';

import { toApiMessages } from './anthropic';
import { PDF_MEDIA_TYPE, isPdf } from '../provider';
import type { CompletionRequest } from '../provider';

const base: CompletionRequest = {
  system: 'read the bill',
  messages: [{ role: 'user', content: 'Read this bill and return the fields.' }],
  tools: [],
};

/** The first content block on the last user message. */
function firstBlock(req: CompletionRequest) {
  const msgs = toApiMessages(req);
  const last = msgs[msgs.length - 1]!;
  expect(Array.isArray(last.content)).toBe(true);
  return (last.content as { type: string }[])[0]!;
}

describe('how an attachment reaches Anthropic', () => {
  it('sends a PDF as a document block, not an image', () => {
    const block = firstBlock({
      ...base,
      attachments: [{ mediaType: PDF_MEDIA_TYPE, base64: 'JVBERi0=' }],
    }) as { type: string; source: { type: string; media_type: string; data: string } };

    expect(block.type).toBe('document');
    expect(block.source.type).toBe('base64');
    expect(block.source.media_type).toBe('application/pdf');
    expect(block.source.data).toBe('JVBERi0=');
  });

  it('still sends a photograph as an image block', () => {
    const block = firstBlock({
      ...base,
      attachments: [{ mediaType: 'image/jpeg', base64: 'AAAA' }],
    }) as { type: string; source: { type: string; media_type: string } };

    expect(block.type).toBe('image');
    expect(block.source.media_type).toBe('image/jpeg');
  });

  /* A household can only send one file at a time today, but the shape allows
     more and the two kinds must not collapse into one another if that changes. */
  it('keeps the two kinds apart in one request', () => {
    const msgs = toApiMessages({
      ...base,
      attachments: [
        { mediaType: PDF_MEDIA_TYPE, base64: 'JVBERi0=' },
        { mediaType: 'image/png', base64: 'BBBB' },
      ],
    });
    const blocks = msgs[msgs.length - 1]!.content as { type: string }[];
    expect(blocks.map((b) => b.type)).toEqual(['document', 'image', 'text']);
  });

  it('carries the prompt text alongside the file', () => {
    const blocks = toApiMessages({
      ...base,
      attachments: [{ mediaType: PDF_MEDIA_TYPE, base64: 'JVBERi0=' }],
    })[0]!.content as { type: string; text?: string }[];
    const text = blocks.find((b) => b.type === 'text');
    expect(text?.text).toBe('Read this bill and return the fields.');
  });

  it('recognises the PDF media type', () => {
    expect(isPdf({ mediaType: 'application/pdf', base64: '' })).toBe(true);
    expect(isPdf({ mediaType: 'image/jpeg', base64: '' })).toBe(false);
  });
});
