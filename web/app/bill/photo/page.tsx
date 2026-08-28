import type { Metadata } from 'next';

import PhotoUpload from './PhotoUpload';
import RouteNav from '../RouteNav';
import '../bill.css';

export const metadata: Metadata = {
  title: 'Upload my electricity bill | Wattlas',
  description:
    'Send your electricity bill as a PDF or a photo and we will read the figures off it, including ' +
    'the twelve-month history. The file is never stored. Does not check bills.',
};

export default function PhotoPage() {
  return (
    <main className="wb">
      <header className="wb-masthead">
        <h1 className="wb-wordmark">Upload my bill</h1>
        <p className="wb-standfirst">
          The PDF your DISCO emailed, or a photograph of the paper one. Either saves typing seven
          fields, and the history table at the bottom settles your tariff status from what you
          actually used rather than from a guess. You check everything before a single number is
          worked out.
        </p>
        <RouteNav />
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
