'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Camera, MessageCircle, SlidersHorizontal } from 'lucide-react';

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
  {
    href: '/bill',
    icon: SlidersHorizontal,
    label: 'Fill in the form',
    desc: 'Type the figures off your bill. Works offline, sends nothing anywhere.',
    color: '#4A7AA5',
  },
  {
    href: '/bill/photo',
    icon: Camera,
    label: 'Read it from a photo',
    desc: 'One photograph fills the fields in. You check them before anything is worked out.',
    color: '#8A4FA8',
  },
  {
    href: '/bill/chat',
    icon: MessageCircle,
    label: 'Ask a question',
    desc: 'Plain English or Roman Urdu. Every figure still comes from the calculator.',
    color: '#2E9E8B',
  },
] as const;

export default function RouteNav() {
  const pathname = usePathname();

  return (
    <nav className="wb-routes" aria-label="Ways to use this page">
      {ROUTES.map(({ href, icon: Icon, label, desc, color }) => {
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
                {current && <span className="wb-route__here">You are here</span>}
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
