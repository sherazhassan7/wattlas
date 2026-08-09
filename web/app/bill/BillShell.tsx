'use client';

import ChatPanel from './chat/ChatPanel';
import { useIsWide } from './useIsWide';

/**
 * The two-column desktop layout.
 *
 * Above 60rem the results page and the chat page become one view: you read your
 * figures and ask about them without losing either. Below it, nothing changes -
 * the chat stays its own route, reached by a link, and no drawer or bottom
 * sheet overlays the results. On a 360px screen those cost more than they give.
 *
 * The chat column is only MOUNTED when there is room for it, not merely hidden.
 * See `useIsWide` for why that distinction matters on a phone.
 *
 * Note what does not happen here: the column is not widened. Prose at 1400px
 * line length is harder to read than at 34rem, not easier, so the results
 * column keeps an inner cap and the screen is filled with a second column
 * instead of stretched text.
 */
export default function BillShell({ children }: { children: React.ReactNode }) {
  const wide = useIsWide();

  return (
    <div className="wb-shell">
      <div className="wb-main">{children}</div>
      {wide && (
        <aside className="wb-aside" aria-label="Ask about your bill">
          <ChatPanel embedded />
        </aside>
      )}
    </div>
  );
}
