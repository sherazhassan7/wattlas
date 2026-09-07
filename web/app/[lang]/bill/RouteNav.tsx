'use client';

import Link from '@/components/i18n/link';
import { usePathname } from 'next/navigation';
import { stripLocale } from '@/lib/i18n/paths';
import { FileUp, MessageCircle, SlidersHorizontal } from 'lucide-react';
import type { Bill } from '@/lib/i18n/dictionaries/en/bill';

/**
 * The three ways in, as three cards.
 *
 * This was a line of small grey text - "Type it in instead · Ask a question" -
 * set in the same colour as the standfirst above it. Someone arriving for the
 * first time read it as the end of a sentence, not as a choice, and never found
 * out that the photo reader or the chat existed. That is a bad outcome for the
 * two features most likely to get a household an answer without typing seven
 * fields.
 *
 * So each route gets a card, an icon, a colour and a line saying what it does.
 * The colours are the ones the map already uses on /explore, so the palette is
 * the site's rather than a third one invented here. The card for the page you
 * are on stays visible and is marked current: a nav that hides where you are
 * makes you count the remaining options to work it out.
 */

const ROUTES = [
  { href: '/bill', key: 'form', icon: SlidersHorizontal, color: '#4A7AA5' },
  { href: '/bill/photo', key: 'photo', icon: FileUp, color: '#8A4FA8' },
  { href: '/bill/chat', key: 'chat', icon: MessageCircle, color: '#2E9E8B' },
] as const;

export default function RouteNav({ t }: { t: Bill['routes'] }) {
  // See the note in nav.tsx: the raw pathname may arrive locale-prefixed.
  const pathname = stripLocale(usePathname());

  return (
    <nav className="wb-routes" aria-label={t.navLabel}>
      {ROUTES.map(({ href, key, icon: Icon, color }) => {
        const { label, desc } = t[key];
        const current = pathname === href;
        /* The badge sits INSIDE the label line, not as a third column of the
           card. As a sibling of the text block with margin-left:auto it took
           whatever width it wanted out of a three-across grid, and at around
           800px it squeezed "Ask a question" down to one word per line. */
        const inner = (
          <>
            <span className="wb-route__icon" style={{ color }} aria-hidden="true">
              <Icon size={18} strokeWidth={1.9} />
            </span>
            <span className="wb-route__text">
              <span className="wb-route__label">
                {label}
                {current && <span className="wb-route__here">{t.here}</span>}
              </span>
              <span className="wb-route__desc">{desc}</span>
            </span>
          </>
        );

        /* A span, not a link, for the current page. A link to where you already
           are does nothing when pressed, which is a small lie told to anyone
           navigating by keyboard or screen reader. */
        return current ? (
          <span
            key={href}
            className="wb-route wb-route--current"
            style={{ ['--route' as string]: color }}
            aria-current="page"
          >
            {inner}
          </span>
        ) : (
          <Link
            key={href}
            href={href}
            className="wb-route"
            style={{ ['--route' as string]: color }}
          >
            {inner}
          </Link>
        );
      })}
    </nav>
  );
}
