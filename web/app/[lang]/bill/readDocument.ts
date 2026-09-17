'use client';

/**
 * Turn a file the household picked into a reading of their bill.
 *
 * Extracted from `PhotoCapture`, which owned all of this privately, because the
 * document is now the FIRST thing `/bill` asks for rather than a side door off
 * the chat composer. Two copies of the compression and the upload would be two
 * chances to get the privacy behaviour wrong, and that behaviour is the part
 * that matters most here.
 *
 * THE FILE IS SENT EXACTLY ONCE and is never held afterwards. The base64 string
 * is a local in `readBillDocument` and goes out of scope when it returns; it
 * never reaches the chat route, which has no image parameter at all. Attaching
 * it to later turns would multiply the cost of a conversation by the size of
 * the picture, and would keep a photograph of somebody's bill alive for as long
 * as they kept talking.
 */

export interface HistoryMonth {
  readonly label: string;
  readonly units: number;
}

export interface Extraction {
  readonly tariffCode: string | null;
  readonly meterRegisters: { units: number }[];
  readonly mdiKw: number | null;
  readonly totalPayablePkr: number | null;
  readonly sanctionedLoadKw: number | null;
  readonly billMonth: number | null;
  readonly disco: string | null;
  readonly history: HistoryMonth[];
}

/** What the extraction MEANS, decided on the server in code rather than by the model. */
export interface Reading {
  readonly extraction: Extraction;
  readonly connectionPhase: 'single' | 'three' | 'unknown';
  readonly meterType: 'standard' | 'tou' | null;
  readonly totalUnits: number | null;
  readonly offPeakUnits: number | null;
  readonly peakUnits: number | null;
  readonly defaultCity: string | null;
  readonly conflicts: string[];
  readonly needsUser: boolean;
}

export interface Suggestion {
  readonly status: 'lifeline' | 'protected' | 'unprotected';
  readonly monthsOverThreshold: number;
  readonly monthsRead: number;
  readonly explanation: string;
}

export interface DocumentResult {
  readonly reading: Reading;
  readonly suggestion: Suggestion | null;
  /** Bytes actually sent, so the household can see what it cost them. */
  readonly sentBytes: number;
  readonly kind: 'photo' | 'pdf';
}

/** Messages this can fail with. Supplied by the caller so they are translated. */
export interface ReadErrors {
  readonly errImage: string;
  readonly errNotPdf: string;
  readonly errTooBig: string;
  readonly errGeneric: string;
}

export class DocumentError extends Error {}

/**
 * Downscale and compress before upload.
 *
 * A phone camera writes four or five megabytes. Data costs your users money and
 * a bill is legible at a fraction of that, so the long edge is capped and the
 * result is re-encoded as JPEG. The size is reported back so it can be shown:
 * someone paying per megabyte deserves to know what they just spent.
 */
async function downscale(
  file: File,
  errImage: string,
): Promise<{ base64: string; bytes: number }> {
  const bitmap = await createImageBitmap(file);
  const longEdge = Math.max(bitmap.width, bitmap.height);
  const scale = longEdge > 1600 ? 1600 / longEdge : 1;
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new DocumentError(errImage);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();

  const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return { base64, bytes: Math.round((base64.length * 3) / 4) };
}

/** The four bytes every PDF starts with: "%PDF". */
function hasPdfHeader(bytes: Uint8Array): boolean {
  return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}

const MAX_PDF_BYTES = 5 * 1024 * 1024;

/**
 * Read a PDF as base64, untouched.
 *
 * No downscaling, because there is nothing to downscale: a DISCO's emailed bill
 * is text, and rasterising it to shrink it would throw away the very thing that
 * makes this path better than a photograph. So the size is checked instead of
 * reduced, and checked here rather than after the upload, so somebody on a
 * metered connection is told before they spend the megabytes.
 *
 * The header is verified too. A file renamed to .pdf otherwise travels all the
 * way to the model and comes back as a vague failure nobody can act on.
 */
async function readPdf(
  file: File,
  errNotPdf: string,
  errTooBig: string,
): Promise<{ base64: string; bytes: number }> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (!hasPdfHeader(bytes)) throw new DocumentError(errNotPdf);
  if (bytes.length > MAX_PDF_BYTES) throw new DocumentError(errTooBig);

  // Chunked, because spreading a multi-megabyte array into fromCharCode blows
  // the argument limit on every engine.
  let binary = '';
  const CHUNK = 0x2000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)));
  }
  return { base64: btoa(binary), bytes: bytes.length };
}

/** Is this a PDF, by MIME type or by the name the user's phone gave it? */
export function looksLikePdf(file: File): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

export async function readBillDocument(
  file: File,
  t: ReadErrors,
): Promise<DocumentResult> {
  const isPdf = looksLikePdf(file);
  const { base64, bytes } = isPdf
    ? await readPdf(file, t.errNotPdf, t.errTooBig)
    : await downscale(file, t.errImage);

  const res = await fetch('/api/bill/photo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      base64,
      mediaType: isPdf ? 'application/pdf' : 'image/jpeg',
    }),
  });

  // The route answers most failures with HTTP 200 and an `{error}` body, so the
  // body is what decides, not the status.
  const data = (await res.json().catch(() => null)) as
    | { reading?: Reading; suggestion?: Suggestion; error?: string }
    | null;

  if (!data || typeof data.error === 'string' || !data.reading) {
    throw new DocumentError(
      (data && typeof data.error === 'string' && data.error) || t.errGeneric,
    );
  }

  return {
    reading: data.reading,
    suggestion: data.suggestion ?? null,
    sentBytes: bytes,
    kind: isPdf ? 'pdf' : 'photo',
  };
}
