import type { Metadata } from 'next';
import { FileUp, MessageCircle } from 'lucide-react';
import Link from 'next/link';

import BillForm from './BillForm';
import BillShell from './BillShell';
import './bill.css';

export const metadata: Metadata = {
  title: 'Where your electricity goes | Wattlas',
  description:
    'Work out where your household units are going, what changing something would actually save, ' +
    'and whether solar is worth it under the 2026 net billing rules. Estimates only. Does not check bills.',
};

export default function BillPage() {
  return (
    <main className="wb">
      <BillShell>
        <header className="wb-masthead">
          <p className="wb-eyebrow">Bill assistant</p>
          <h1 className="wb-wordmark">Where your electricity goes</h1>
          <p className="wb-standfirst">
            Nine short questions, most of them optional. At the end you get where your units are
            going, what the next one costs you, and whether solar would pay.
          </p>
        </header>

        <BillForm />

        {/* The small print, folded away.

            All of it used to sit open on the page: the standing disclaimer, the
            privacy note, the list of what the engine assumes. Every line is
            worth keeping and none of it is worth reading first. Someone landing
            here to work out a bill met three paragraphs of caveats before the
            first question, which reads as a warning that the tool is not to be
            trusted rather than as the honesty it was meant to be.

            A <details> is the right control precisely because it is not a modal
            or a tooltip: it is on the page, it is in the document for anyone
            searching or printing it, and it costs one press. */}
        <div className="wb-smallprint">
          <details className="wb-fold">
            <summary>What this tool does, and what it will not do</summary>
            <div className="wb-fold__body">
              <p>
                <b>It does not check your bill.</b> It cannot tell you whether you were charged
                correctly and it does not try to. Every figure is an estimate built from the
                notified tariff and from typical equipment ratings, not from a reading of your
                meter. If you think your bill is wrong, that is a matter for your DISCO.
              </p>
              <p>
                It works out the energy charge and the fixed charge. It does not model GST,
                electricity duty, the TV fee, or the surcharges that move month to month. So the
                figures here will not add up to the amount printed on your bill, and are not meant
                to. If you enter your bill total we use it to work out your real all-in rate per
                unit, which is the one honest bridge between the two.
              </p>
              <p>
                The tariff is the notified 2026 schedule. Where a rule is genuinely unsettled in
                the published documents, this tool says so rather than picking a number. The
                protected-status lookback period is the main one.
              </p>
            </div>
          </details>

          <details className="wb-fold">
            <summary>Where your answers go</summary>
            <div className="wb-fold__body">
              <p>
                The form is worked out on our server and nothing is stored. Your answers are held in
                this browser tab so the assistant can use them without asking you twice, and they
                are gone when you close it.
              </p>
              <p>
                If you ask the assistant a question, that question and those figures go to the AI
                provider that answers it. Nothing else does. A photograph of a bill is read once
                and discarded. It is never uploaded anywhere as an image.
              </p>
            </div>
          </details>

          <div className="wb-alts">
            <Link href="/bill/photo" className="wb-alt">
              <FileUp size={15} strokeWidth={1.9} aria-hidden="true" />
              Upload my bill (PDF or photo)
            </Link>
            <Link href="/bill/chat" className="wb-alt">
              <MessageCircle size={15} strokeWidth={1.9} aria-hidden="true" />
              Just ask Bijli Baba
            </Link>
          </div>
        </div>
      </BillShell>
    </main>
  );
}
