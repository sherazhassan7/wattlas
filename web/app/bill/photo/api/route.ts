/**
 * POST /bill/photo/api
 *
 * Reads a photograph of a bill and returns the extracted fields for the
 * household to confirm. Nothing is calculated here.
 *
 * PRIVACY, NON-NEGOTIABLE.
 *   - The image is never written to disk, never logged, never stored.
 *   - It exists as a base64 string in this function's scope for one request.
 *   - Name, address, reference number and QR code are not in the extraction
 *     schema, so they are never in the response and never in a log line.
 *   - The only thing logged is the token count and the cost.
 */

import { NextResponse } from 'next/server';

import tariffJson from '@/data/2026-CY.json';
import { checkRateLimit, checkSpendCap, recordSpend } from '@/lib/chat/limits';
import {
  EXTRACTION_PROMPT,
  EXTRACTION_SCHEMA,
  interpret,
  suggestStatus,
  validateExtraction,
} from '@/lib/chat/photo';
import { PDF_MEDIA_TYPE, costPerCall, selectProvider } from '@/lib/chat/provider';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 4 MB of base64, roughly 3 MB of JPEG.
 *
 * The client downscales to 1600px on the long edge at quality 0.7 before it
 * uploads, which puts a phone photograph well under this. The cap is here for
 * the case where that did not happen.
 */
const MAX_IMAGE_BASE64_CHARS = 4_000_000;

/**
 * 6.8 MB of base64, roughly 5 MB of PDF.
 *
 * Larger than the image cap because a PDF cannot be downscaled on the way in:
 * re-encoding a photograph loses detail nobody misses, while re-encoding a
 * document would mean rasterising it and throwing away the very text that makes
 * this path more accurate than a photograph. A DISCO's emailed bill is usually
 * a few hundred kilobytes, so this is generous rather than tight.
 */
const MAX_PDF_BASE64_CHARS = 6_800_000;

const THRESHOLD_UNITS =
  (tariffJson as { domestic: { protected: { thresholdUnits: number } } }).domestic.protected
    .thresholdUnits;

/**
 * Does this base64 payload actually begin "%PDF-"?
 *
 * Eight characters of base64 carry the first six bytes, which is all the header
 * needs. Decoding the whole file to check its first line would mean holding a
 * second copy of it in memory for no additional certainty.
 */
function looksLikePdf(base64: string): boolean {
  try {
    return Buffer.from(base64.slice(0, 8), 'base64').toString('latin1').startsWith('%PDF-');
  } catch {
    return false;
  }
}

function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('x-real-ip') ?? 'unknown';
}

export async function POST(req: Request) {
  const ip = clientIp(req);
  if (!(await checkRateLimit(ip)).allowed) {
    return NextResponse.json(
      { error: 'Too many uploads in a short time. Try again in a minute, or use the form.' },
      { status: 429 },
    );
  }
  if (!(await checkSpendCap()).allowed) {
    return NextResponse.json(
      { error: 'Reading photographs is switched off for today. The form works as normal.' },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Send JSON.' }, { status: 400 });
  }

  const b = (body ?? {}) as Record<string, unknown>;
  const base64 = typeof b.base64 === 'string' ? b.base64 : '';
  const mediaType = typeof b.mediaType === 'string' ? b.mediaType : 'image/jpeg';
  if (!base64) return NextResponse.json({ error: 'No file.' }, { status: 400 });

  const isPdfUpload = mediaType === PDF_MEDIA_TYPE;
  if (!isPdfUpload && !/^image\/(jpeg|png|webp)$/.test(mediaType)) {
    return NextResponse.json(
      { error: 'Send a PDF, or a JPEG, PNG or WebP photo.' },
      { status: 400 },
    );
  }

  if (base64.length > (isPdfUpload ? MAX_PDF_BASE64_CHARS : MAX_IMAGE_BASE64_CHARS)) {
    return NextResponse.json(
      {
        error: isPdfUpload
          ? 'That PDF is larger than we can read. If it has several months in it, send just the one page.'
          : 'That photo is too large. Take it again from a little further back.',
      },
      { status: 413 },
    );
  }

  // A PDF must start with the version header. Checked because a file renamed to
  // .pdf otherwise reaches the model as bytes it cannot parse, and comes back as
  // a vague failure the household cannot act on.
  if (isPdfUpload && !looksLikePdf(base64)) {
    return NextResponse.json(
      { error: 'That file is not a PDF, whatever it is named. Send the bill as a PDF or a photo.' },
      { status: 400 },
    );
  }

  const provider = await selectProvider().catch(() => null);
  if (!provider || !provider.supportsVision) {
    return NextResponse.json(
      {
        error:
          'Reading a bill is not available at the moment. The form on the bill page takes the same ' +
          'figures typed in and works exactly as well.',
      },
      { status: 503 },
    );
  }
  if (isPdfUpload && !provider.supportsPdf) {
    return NextResponse.json(
      {
        error:
          'This assistant cannot read PDFs at the moment. A photograph of the bill works, and so ' +
          'does the form.',
      },
      { status: 503 },
    );
  }

  try {
    const res = await provider.complete({
      system: EXTRACTION_PROMPT,
      messages: [{ role: 'user', content: 'Read this bill and return the fields.' }],
      tools: [],
      attachments: [{ mediaType, base64 }],
      jsonSchema: { name: 'bill_extraction', schema: EXTRACTION_SCHEMA },
    });

    const cost = costPerCall(res.usage);
    await recordSpend(cost);
    // Token counts and cost only. Never the image, never a field value.
    console.info(
      `[wattlas-photo] ${provider.name} in=${res.usage.inputTokens} out=${res.usage.outputTokens} ` +
        `cost=$${cost.toFixed(5)}`,
    );

    if (res.refused || !res.text) {
      return NextResponse.json(
        { error: 'I could not read that one. Type the figures into the form instead.' },
        { status: 200 },
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(res.text);
    } catch {
      // Some providers wrap JSON in prose. Take the first object and no more.
      const m = res.text.match(/\{[\s\S]*\}/);
      if (!m) {
        return NextResponse.json(
          { error: 'I could not read that one. Type the figures into the form instead.' },
          { status: 200 },
        );
      }
      try {
        parsed = JSON.parse(m[0]);
      } catch {
        return NextResponse.json(
          { error: 'I could not read that one. Type the figures into the form instead.' },
          { status: 200 },
        );
      }
    }

    const extraction = validateExtraction(parsed);
    // Everything the model used to guess is decided here instead: phase and
    // meter type from the printed tariff code, the month's units as the SUM of
    // the meter rows, the city as a pre-selection from the DISCO.
    const reading = interpret(extraction);
    const suggestion = suggestStatus(reading.extraction.history, THRESHOLD_UNITS, reading.totalUnits);

    return NextResponse.json({ reading, suggestion });
  } catch (e) {
    console.error('[wattlas-photo] provider error', e instanceof Error ? e.message : e);
    return NextResponse.json(
      { error: 'Something went wrong reading that. The form takes the same figures typed in.' },
      { status: 200 },
    );
  }
}
