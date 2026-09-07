import type { Metadata } from 'next';
import { FileUp, MessageCircle } from 'lucide-react';
import Link from '@/components/i18n/link';

import BillForm from './BillForm';
import BillShell from './BillShell';
import './bill.css';
import { getDictionary } from '@/lib/i18n/dictionaries';
import type { Locale } from '@/lib/i18n/config';

export function generateMetadata({ params }: { params: { lang: Locale } }): Metadata {
  const { page } = getDictionary(params.lang).bill;
  return { title: page.metaTitle, description: page.metaDescription };
}

export default function BillPage({ params }: { params: { lang: Locale } }) {
  const d = getDictionary(params.lang);
  return (
    <main className="wb">
      <BillShell
        launchName={d.bill.page.launchName}
        launchSub={d.bill.page.launchSub}
        launcher={d.bill.launcher}
        chat={d.bill.chatUi}
        upload={d.bill.upload}
        welcome={d.bill.welcome}
      >
        <header className="wb-masthead">
          <p className="wb-eyebrow">{d.bill.page.eyebrow}</p>
          <h1 className="wb-wordmark">{d.bill.page.title}</h1>
          <p className="wb-standfirst">
            {d.bill.page.standfirst}
          </p>
        </header>

        <BillForm t={d.bill} />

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
            <summary>{d.bill.page.foldWhat}</summary>
            <div className="wb-fold__body">
              <p>
                <b>{d.bill.folds.whatBold}</b>
                {d.bill.folds.whatRest}
              </p>
              <p>{d.bill.folds.whatCharges}</p>
              <p>{d.bill.folds.whatTariff}</p>
            </div>
          </details>

          <details className="wb-fold">
            <summary>{d.bill.page.foldWhere}</summary>
            <div className="wb-fold__body">
              <p>{d.bill.folds.whereForm}</p>
              <p>{d.bill.folds.whereChat}</p>
            </div>
          </details>

          <div className="wb-alts">
            <Link href="/bill/photo" className="wb-alt">
              <FileUp size={15} strokeWidth={1.9} aria-hidden="true" />
              {d.bill.page.altPhoto}
            </Link>
            <Link href="/bill/chat" className="wb-alt">
              <MessageCircle size={15} strokeWidth={1.9} aria-hidden="true" />
              {d.bill.page.altChat}
            </Link>
          </div>
        </div>
      </BillShell>
    </main>
  );
}
