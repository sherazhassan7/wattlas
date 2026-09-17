import type { Metadata } from 'next';

import Link from '@/components/i18n/link';

import BijliBaba from '@/components/bijli-baba';
import ChatPanel from './ChatPanel';
import '../bill.css';
import { getDictionary } from '@/lib/i18n/dictionaries';
import type { Locale } from '@/lib/i18n/config';

export function generateMetadata({ params }: { params: { lang: Locale } }): Metadata {
  const { chat } = getDictionary(params.lang).bill;
  return { title: chat.metaTitle, description: chat.metaDescription };
}

export default function ChatPage({ params }: { params: { lang: Locale } }) {
  const d = getDictionary(params.lang).bill;
  return (
    <main className="wb">
      <header className="wb-masthead">
        {/* He gets a face at the top of his own page. 80px is the size the
            character sheet gives the chat header, and it is the largest he
            appears anywhere in the product. */}
        <div className="wb-babahead">
          <BijliBaba mood="rest" size={80} />
          <div>
            <h1 className="wb-wordmark wb-wordmark--baba">{d.chat.name}</h1>
            <p className="wb-babahead__role">{d.chat.role}</p>
          </div>
        </div>
        <p className="wb-babahead__line">{d.chat.line}</p>
        <p className="wb-standfirst">{d.chat.standfirst}</p>
        {/* One way back, not a three-way choice. Uploading a document is the
            first thing /bill asks for now, so the form and the photo are the
            same door and presenting them as two was half the confusion. */}
        <Link href="/bill" className="wb-backlink">
          {d.routes.form.label}
        </Link>
      </header>

      <ChatPanel t={d.chatUi} upload={d.upload} />

      {/* The standing disclaimer stays visible on this page, not behind a link.
          It is the single most important sentence on the site and the chat is
          the surface most likely to be asked to contradict it. */}
      <p className="wb-disclaimer">{d.chat.disclaimer}</p>
    </main>
  );
}
