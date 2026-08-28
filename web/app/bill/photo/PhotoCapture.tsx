'use client';

import { useState } from 'react';

import type { HouseholdContext } from '@/lib/chat/context';

import { CITIES } from '../cities';

/**
 * Photograph a bill, read it, confirm it, hand back a context.
 *
 * Shared by the standalone `/bill/photo` page and by the attach control in the
 * chat composer, because they are the same three steps and the second one is
 * where the legal exposure lives. Two implementations would mean two chances to
 * get the confirmation screen wrong.
 *
 * THE IMAGE IS SENT EXACTLY ONCE, on the extraction call below, and is never
 * held afterwards: the base64 string is a local in `onPick` and goes out of
 * scope when it returns. It never reaches the chat route, which has no image
 * parameter at all. Attaching it to later turns would multiply the cost of a
 * conversation by the size of the picture.
 */

interface HistoryMonth {
  label: string;
  units: number;
}

interface Extraction {
  tariffCode: string | null;
  meterRegisters: { units: number }[];
  mdiKw: number | null;
  totalPayablePkr: number | null;
  sanctionedLoadKw: number | null;
  billMonth: number | null;
  disco: string | null;
  history: HistoryMonth[];
}

/** What the extraction MEANS, decided on the server in code rather than by the model. */
interface Reading {
  extraction: Extraction;
  connectionPhase: 'single' | 'three' | 'unknown';
  meterType: 'standard' | 'tou' | null;
  totalUnits: number | null;
  offPeakUnits: number | null;
  peakUnits: number | null;
  defaultCity: string | null;
  conflicts: string[];
  needsUser: boolean;
}

interface Suggestion {
  status: 'lifeline' | 'protected' | 'unprotected';
  monthsOverThreshold: number;
  monthsRead: number;
  explanation: string;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/**
 * Downscale and compress before upload.
 *
 * A phone camera writes four or five megabytes. Data costs your users money and
 * a bill is legible at a fraction of that, so the long edge is capped and the
 * result is re-encoded as JPEG. The resulting size is shown before anything is
 * sent, because someone paying per megabyte deserves to know what they are
 * about to spend.
 */
async function downscale(file: File): Promise<{ base64: string; bytes: number }> {
  const bitmap = await createImageBitmap(file);
  const longEdge = Math.max(bitmap.width, bitmap.height);
  const scale = longEdge > 1600 ? 1600 / longEdge : 1;
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not read that image on this device.');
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
const MAX_PDF_BYTES = 5 * 1024 * 1024;

async function readPdf(file: File): Promise<{ base64: string; bytes: number }> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (!hasPdfHeader(bytes)) {
    throw new Error('That file is not a PDF, whatever it is named. Send the bill as a PDF or a photo.');
  }
  if (bytes.length > MAX_PDF_BYTES) {
    throw new Error(
      'That PDF is larger than we can read. If it has several months in it, send just the one page.',
    );
  }

  // Chunked, because spreading a multi-megabyte array into fromCharCode blows
  // the argument limit on every engine.
  let binary = '';
  const CHUNK = 0x2000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)));
  }
  return { base64: btoa(binary), bytes: bytes.length };
}

const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

export default function PhotoCapture({
  onConfirm,
  onCancel,
}: {
  onConfirm: (ctx: HouseholdContext) => void;
  onCancel?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [size, setSize] = useState<number | null>(null);
  const [kind, setKind] = useState<'photo' | 'pdf'>('photo');
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);

  /* The fields the household confirms or fills. A bill prints most of these;
     city and daytime occupancy it cannot, so they are asked here rather than
     guessed. */
  const [status, setStatus] = useState<Suggestion['status']>('unprotected');
  /* Empty by default. An unselected dropdown the household must fill is honest;
     defaulting to Lahore would be quietly wrong for everyone outside Punjab. */
  const [city, setCity] = useState<string>('');
  const [occupancy, setOccupancy] = useState<'someone_home' | 'empty_daytime'>('someone_home');
  const [offPeak, setOffPeak] = useState('');
  const [peak, setPeak] = useState('');
  const [units, setUnits] = useState('');
  const [load, setLoad] = useState('');
  const [month, setMonth] = useState('');
  const [meterType, setMeterType] = useState<'standard' | 'tou'>('standard');
  const [phase, setPhase] = useState<'single' | 'three' | 'unknown'>('unknown');

  async function onPick(file: File | undefined) {
    if (!file) return;
    setError(null);
    setReading(null);
    setBusy(true);
    try {
      /* Trust the extension as well as the reported type. Some Android file
         pickers hand over an empty `type` for a document, and a bill that
         arrives as application/octet-stream is still the bill. */
      const isPdf =
        file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
      setKind(isPdf ? 'pdf' : 'photo');

      const { base64, bytes } = isPdf ? await readPdf(file) : await downscale(file);
      setSize(bytes);
      const res = await fetch('/bill/photo/api', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ base64, mediaType: isPdf ? 'application/pdf' : 'image/jpeg' }),
      });
      const data = await res.json();
      if (data?.error) {
        setError(String(data.error));
        return;
      }
      const r = data.reading as Reading;
      setReading(r);
      setSuggestion(data.suggestion);
      setStatus(data.suggestion?.status ?? 'unprotected');
      setUnits(r.totalUnits === null ? '' : String(r.totalUnits));
      setLoad(r.extraction.sanctionedLoadKw === null ? '' : String(r.extraction.sanctionedLoadKw));
      setMonth(r.extraction.billMonth === null ? '' : String(r.extraction.billMonth));
      setOffPeak(r.offPeakUnits === null ? '' : String(r.offPeakUnits));
      setPeak(r.peakUnits === null ? '' : String(r.peakUnits));
      setMeterType(r.meterType ?? 'standard');
      setPhase(r.connectionPhase);
      // A pre-selection, not an answer: several DISCOs cover more than one city
      // on this list, so the household's choice is the authority and this only
      // saves them scrolling.
      setCity(r.defaultCity ?? '');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work. Type the figures in instead.');
    } finally {
      setBusy(false);
    }
    // The base64 string went out of scope with this function. Nothing holds the
    // file, here or on the server.
  }

  const offPeakNum = Number(offPeak);
  const peakNum = Number(peak);
  const isTou = meterType === 'tou';
  const unitsNum = isTou ? offPeakNum + peakNum : Number(units);
  const loadNum = Number(load);
  const monthNum = Number(month);
  const ready =
    Number.isFinite(unitsNum) && unitsNum > 0 &&
    Number.isFinite(loadNum) && loadNum > 0 &&
    Number.isInteger(monthNum) && monthNum >= 1 && monthNum <= 12 &&
    city !== '' &&
    (!isTou || (Number.isFinite(offPeakNum) && Number.isFinite(peakNum)));

  function confirm(r: Reading) {
    const x = r.extraction;
    onConfirm({
      source: 'photo',
      capturedAt: new Date().toISOString(),
      household: {
        city,
        monthlyUnits: Math.round(unitsNum),
        status,
        sanctionedLoadKw: loadNum,
        occupancy,
        connectionPhase: phase,
        meterType,
        ...(isTou
          ? {
              offPeakUnits: Math.round(offPeakNum),
              peakUnits: Math.round(peakNum),
              ...(x.mdiKw !== null ? { mdiKw: x.mdiKw } : {}),
            }
          : {}),
      },
      billMonth: monthNum,
      billAmountPkr: x.totalPayablePkr,
      inventory: [],
      hasTouMeter: isTou,
      daysElapsed: null,
      ...(x.history.length
        ? { consumptionHistory: x.history.map((h) => ({ month: h.label, units: h.units })) }
        : {}),
    });
  }

  return (
    <div className="wb-photo">
      {/* BEFORE the upload control, not behind a link. Someone deciding whether
          to hand over a photograph of their bill needs the facts at the moment
          of the decision, not after it. */}
      <section className="wb-card wb-privacy">
        <h2 className="wb-label">Before you upload</h2>
        <ul className="wb-privacy__list">
          <li>
            The file is sent to a third-party AI provider to be read, whether it is a photo or a
            PDF. That is the only way this works, and if you would rather not, the form takes the
            same figures typed in.
          </li>
          <li>It is never stored. Not on disk, not in a log, not in a database.</li>
          <li>
            It is sent once, to be read. It is not kept and not sent again when you ask a question
            afterwards.
          </li>
          <li>
            What we read off it stays in this browser tab until you close it, and is sent to the AI
            provider each time you ask a question about your bill.
          </li>
          <li>
            Your name, address and the QR code are not read at all. They are not part of what we ask
            for, so there is nothing to leak.
          </li>
          <li>
            Your reference number is not read either. The company name printed on the bill is enough
            to know which DISCO you are on.
          </li>
          <li>Nothing is calculated until you have checked every field on the next screen.</li>
        </ul>
      </section>

      {!reading && (
        <section className="wb-card">
          <label className="wb-label" htmlFor="wb-photo-input">
            Your bill, as a PDF or a photo
          </label>
          {/* No `capture` attribute.
              It used to say capture="environment", which opens the camera
              directly on most phones and never shows the file picker - so the
              PDF the DISCO emailed was unreachable on the device most people
              read their email on. Dropping it gives the normal picker, which
              still offers the camera. */}
          <input
            id="wb-photo-input"
            className="wb-input"
            type="file"
            accept="application/pdf,.pdf,image/*"
            disabled={busy}
            onChange={(e) => onPick(e.target.files?.[0])}
          />
          <p className="wb-hint">
            If your DISCO emails you a PDF, send that one. It reads more accurately than a
            photograph, because the figures are text rather than a picture of text.
          </p>
          <p className="wb-hint">
            Photographing it instead? Get the whole page in frame, including the twelve-month
            history table at the bottom. That table is what tells us your tariff status without you
            having to guess it.
          </p>
          {size !== null && (
            <p className="wb-hint">
              Sent: {kb(size)}
              {kind === 'photo' ? ' after compression.' : '. PDFs are sent as they are.'}
            </p>
          )}
          {busy && <p className="wb-hint">Reading it…</p>}
          {error && <p className="wb-error">{error}</p>}
          {onCancel && (
            <button type="button" className="wb-chat__attach" onClick={onCancel}>
              Cancel
            </button>
          )}
        </section>
      )}

      {reading && (
        <section className="wb-card">
          <h2 className="wb-label">Check these before we work anything out</h2>
          <p className="wb-hint">
            Read straight off the {kind === 'pdf' ? 'PDF' : 'photo'}. Anything wrong here makes every
            figure afterwards wrong, so
            it is worth ten seconds.
          </p>

          {/* Anything the bill did not settle, or settled two ways at once.
              Surfaced as a question rather than resolved: only the household can
              see the paper. */}
          {reading.conflicts.length > 0 && (
            <div className="wb-correction">
              {reading.conflicts.map((c, i) => (
                <p key={i}>{c}</p>
              ))}
            </div>
          )}

          <label className="wb-field">
            <span className="wb-label">Meter rows on your bill</span>
            <select
              className="wb-select"
              value={meterType}
              onChange={(e) => setMeterType(e.target.value as 'standard' | 'tou')}
            >
              <option value="standard">One row, ordinary meter</option>
              <option value="tou">Two rows, time-of-use meter</option>
            </select>
            <span className="wb-hint">
              {reading.extraction.tariffCode
                ? `Your TARIFF code reads ${reading.extraction.tariffCode}.`
                : 'We could not read your TARIFF code.'}{' '}
              {isTou
                ? 'A time-of-use connection has no slabs and no 200-unit threshold. We will show you your peak split instead.'
                : ''}
            </span>
          </label>

          {isTou ? (
            <>
              <label className="wb-field">
                <span className="wb-label">Off-peak units (first row)</span>
                <input
                  className="wb-input"
                  type="number"
                  inputMode="numeric"
                  value={offPeak}
                  onChange={(e) => setOffPeak(e.target.value)}
                />
              </label>
              <label className="wb-field">
                <span className="wb-label">Peak units (second row)</span>
                <input
                  className="wb-input"
                  type="number"
                  inputMode="numeric"
                  value={peak}
                  onChange={(e) => setPeak(e.target.value)}
                />
              </label>
              <p className="wb-hint">
                That is {Number.isFinite(unitsNum) ? Math.round(unitsNum) : 0} units in total. Both
                rows count: the first is what your bill charges at the lower rate, the second at the
                higher one.
              </p>
            </>
          ) : (
            <label className="wb-field">
              <span className="wb-label">Units this month</span>
              <input
                className="wb-input"
                type="number"
                inputMode="numeric"
                value={units}
                onChange={(e) => setUnits(e.target.value)}
              />
            </label>
          )}

          <label className="wb-field">
            <span className="wb-label">Sanctioned load, kW</span>
            <input
              className="wb-input"
              type="number"
              inputMode="decimal"
              step="0.5"
              value={load}
              onChange={(e) => setLoad(e.target.value)}
            />
          </label>

          <label className="wb-field">
            <span className="wb-label">Connection</span>
            <select
              className="wb-select"
              value={phase}
              onChange={(e) => setPhase(e.target.value as 'single' | 'three' | 'unknown')}
            >
              <option value="single">Single phase</option>
              <option value="three">Three phase</option>
              <option value="unknown">Not sure</option>
            </select>
          </label>

          <label className="wb-field">
            <span className="wb-label">Month this bill covers</span>
            <select className="wb-select" value={month} onChange={(e) => setMonth(e.target.value)}>
              <option value="">Choose…</option>
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
          </label>

          {/* A bill names its distribution company, not a city, and several
              companies cover more than one city on this list. So the DISCO only
              pre-selects; the household's choice is the authority. */}
          <label className="wb-field">
            <span className="wb-label">Closest city</span>
            <select className="wb-select" value={city} onChange={(e) => setCity(e.target.value)}>
              <option value="">Choose…</option>
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <span className="wb-hint">
              {reading.defaultCity
                ? `Your bill is from ${reading.extraction.disco ?? 'your DISCO'}, so we have suggested ${reading.defaultCity}. Change it if you are somewhere else they cover.`
                : 'We could not tell which company issued this bill, so please pick the city closest to you.'}
            </span>
          </label>

          <label className="wb-field">
            <span className="wb-label">Is anyone home during the day?</span>
            <select
              className="wb-select"
              value={occupancy}
              onChange={(e) => setOccupancy(e.target.value as 'someone_home' | 'empty_daytime')}
            >
              <option value="someone_home">Usually yes</option>
              <option value="empty_daytime">Usually empty</option>
            </select>
          </label>

          <dl className="wb-readout">
            <div className="wb-readout__row">
              <dt>Total payable</dt>
              <dd>
                {reading.extraction.totalPayablePkr === null
                  ? 'could not read'
                  : `Rs ${Math.round(reading.extraction.totalPayablePkr).toLocaleString('en-PK')}`}
              </dd>
            </div>
            <div className="wb-readout__row">
              <dt>Tariff code</dt>
              <dd>{reading.extraction.tariffCode ?? 'could not read'}</dd>
            </div>
            {isTou && (
              <div className="wb-readout__row">
                <dt>MDI</dt>
                <dd>
                  {reading.extraction.mdiKw === null ? 'could not read' : `${reading.extraction.mdiKw} kW`}
                </dd>
              </div>
            )}
            <div className="wb-readout__row">
              <dt>Distribution company</dt>
              <dd>{reading.extraction.disco ?? 'could not read'}</dd>
            </div>
          </dl>

          {reading.extraction.history.length > 0 && (
            <>
              <h3 className="wb-label">What the history table says</h3>
              <ul className="wb-history">
                {reading.extraction.history.map((h, i) => (
                  <li key={`${h.label}-${i}`} className="wb-history__row">
                    <span className="wb-history__month">{h.label}</span>
                    <span className="wb-history__units">{h.units}</span>
                  </li>
                ))}
              </ul>
            </>
          )}

          {suggestion && !isTou && (
            <div className="wb-correction">
              <p>{suggestion.explanation}</p>
              <label className="wb-label" htmlFor="wb-photo-status">
                Tariff status we will use
              </label>
              <select
                id="wb-photo-status"
                className="wb-select"
                value={status}
                onChange={(e) => setStatus(e.target.value as Suggestion['status'])}
              >
                <option value="protected">Protected</option>
                <option value="unprotected">Unprotected</option>
                <option value="lifeline">Lifeline</option>
              </select>
              <p className="wb-hint">
                This is what the history suggests, not a finding. Your bill prints your tariff
                category and that is the one that counts.
              </p>
            </div>
          )}

          {isTou && (
            <p className="wb-hint">
              A time-of-use connection has no protected status and no slabs, so there is nothing to
              decide here: you are charged two flat rates whatever you use.
            </p>
          )}

          <p className="wb-hint">
            The {kind === 'pdf' ? 'PDF' : 'photo'} has already been discarded. Only the fields above
            were kept, and only in your
            browser. They stay in this tab until you close it, and are sent to the AI provider when
            you ask a question about your bill.
          </p>

          <button
            type="button"
            className="wb-submit"
            disabled={!ready}
            onClick={() => confirm(reading)}
          >
            Use these figures
          </button>
          {!ready && (
            <p className="wb-hint">
              Units, sanctioned load, the bill month and a city are needed before anything can be
              worked out. Fill in whatever could not be read.
            </p>
          )}
          {onCancel && (
            <button type="button" className="wb-chat__attach" onClick={onCancel}>
              Cancel
            </button>
          )}
        </section>
      )}
    </div>
  );
}
