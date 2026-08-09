import type { Metadata } from 'next';
import Link from 'next/link';

import PhotoUpload from './PhotoUpload';
import '../bill.css';

export const metadata: Metadata = {
  title: 'Read my bill from a photo | Wattlas',
  description:
    'Photograph your electricity bill and we will read the figures off it, including the twelve-month ' +
    'history. The image is never stored. Does not check bills.',
};

export default function PhotoPage() {
  return (
    <main className="wb">
      <header className="wb-masthead">
        <h1 className="wb-wordmark">Read my bill from a photo</h1>
        <p className="wb-standfirst">
          One photograph saves typing seven fields, and the history table at the bottom of your bill
          settles your tariff status from what you actually used rather than from a guess. You check
          everything before a single number is worked out.
        </p>
        <p className="wb-hint">
          <Link href="/bill">Type it in instead</Link> · <Link href="/bill/chat">Ask a question</Link>
        </p>
      </header>

      <PhotoUpload />

      <p className="wb-disclaimer">
        Estimates only. Reading your bill is not the same as checking it. This tool does not model
        GST, duty, surcharges or the TV fee, so it cannot produce a figure comparable with the amount
        printed on your bill and will never tell you a bill is right or wrong. Billing disputes go to
        your DISCO.
      </p>
    </main>
  );
}
