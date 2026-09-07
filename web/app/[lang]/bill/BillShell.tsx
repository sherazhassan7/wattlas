'use client';

import ChatLauncher from './ChatLauncher';
import Welcome from './Welcome';
import type { Bill } from '@/lib/i18n/dictionaries/en/bill';

/**
 * The page frame: one reading column, plus the two things that float over it.
 *
 * This used to be a two-column desktop layout - results on the left, a
 * permanently mounted chat on the right, above 60rem. That was overturned for a
 * reason that had nothing to do with the layout being wrong and everything to
 * do with who was looking at it. Someone who already understands this page is
 * well served by seeing their figures and the assistant at once. Someone who
 * has never seen it is handed a split screen, a form of twenty-five inputs and
 * a chatbot, and asked to work out which one they are meant to use. They were
 * bouncing.
 *
 * So the chat becomes a launcher (see ChatLauncher) and the column keeps the
 * page to one thing at a time. Nothing was lost in the trade: the assistant
 * still receives the figures the moment the form is submitted, and it still
 * opens itself when "Ask about these figures" is pressed.
 */
export default function BillShell({
  children,
  launchName,
  launchSub,
  launcher,
  chat,
  upload,
  welcome,
}: {
  children: React.ReactNode;
  launchName: string;
  launchSub: string;
  launcher: Bill['launcher'];
  chat: Bill['chatUi'];
  upload: Bill['upload'];
  welcome: Bill['welcome'];
}) {
  return (
    <>
      <div className="wb-main">{children}</div>
      {/* First visit only, and only in this browser. See Welcome for why that
          is not the IP-address test it was asked to be. */}
      <Welcome t={welcome} />
      <ChatLauncher
        label={launchName}
        sub={launchSub}
        t={launcher}
        chat={chat}
        upload={upload}
      />
    </>
  );
}
