import type { Metadata } from 'next';

import BijliBaba from '@/components/bijli-baba';
import ChatPanel from './ChatPanel';
import RouteNav from '../RouteNav';
import '../bill.css';

export const metadata: Metadata = {
  title: 'Ask Bijli Baba about your bill | Wattlas',
  description:
    'Ask about your electricity bill in plain English or Roman Urdu. Every figure comes from the ' +
    'calculator, never from the model. Does not check bills.',
};

export default function ChatPage() {
  return (
    <main className="wb">
      <header className="wb-masthead">
        {/* He gets a face at the top of his own page. 80px is the size the
            character sheet gives the chat header, and it is the largest he
            appears anywhere in the product. */}
        <div className="wb-babahead">
          <BijliBaba mood="rest" size={80} />
          <div>
            <h1 className="wb-wordmark wb-wordmark--baba">Bijli Baba</h1>
            <p className="wb-babahead__role">Bill assistant</p>
          </div>
        </div>
        <p className="wb-babahead__line">
          Send me your bill. I will tell you where the money went.
        </p>
        <p className="wb-standfirst">
          English or Roman Urdu. Every number he gives you was produced by the same calculator
          behind the form, and anything he cannot trace to one gets thrown away before it reaches
          you.
        </p>
        <RouteNav />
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
