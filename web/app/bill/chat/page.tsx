import type { Metadata } from 'next';
import Link from 'next/link';

import ChatPanel from './ChatPanel';
import '../bill.css';

export const metadata: Metadata = {
  title: 'Ask about your bill | Wattlas',
  description:
    'Ask about your electricity bill in plain English or Roman Urdu. Every figure comes from the ' +
    'calculator, never from the model. Does not check bills.',
};

export default function ChatPage() {
  return (
    <main className="wb">
      <header className="wb-masthead">
        <h1 className="wb-wordmark">Ask about your bill</h1>
        <p className="wb-standfirst">
          Ask in English or Roman Urdu. Every number you see here was produced by the same
          calculator behind the form, and anything the model cannot trace to one gets thrown away
          before it reaches you.
        </p>
        <p className="wb-hint">
          <Link href="/bill">Use the form instead</Link> · <Link href="/bill/photo">Read my bill from a photo</Link>
        </p>
      </header>

      <ChatPanel />

      {/* The standing disclaimer stays visible on this page, not behind a link.
          It is the single most important sentence on the site and the chat is
          the surface most likely to be asked to contradict it. */}
      <p className="wb-disclaimer">
        Estimates only. This tool does not check bills and will never tell you a bill is wrong. It
        works out the energy charge and the fixed charge from the notified tariff and does not model
        GST, duty, surcharges or the TV fee, so nothing here can be compared with the amount printed
        on your bill. Billing disputes go to your DISCO.
      </p>
    </main>
  );
}
