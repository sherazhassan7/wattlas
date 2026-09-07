'use client';

import NextLink from 'next/link';
import type { ComponentProps } from 'react';

import { localeHref } from '@/lib/i18n/paths';
import { useLocale } from '@/lib/i18n/locale-context';

/**
 * `<Link>`, but it cannot forget the reader's language.
 *
 * A bare `localeHref()` helper would work exactly until the next person adds a
 * link and does not call it — and then one click silently drops an Urdu reader
 * back into English, with nothing failing and no test catching it. The site
 * already had that bug shape once: a lone `<a href="/methodology">` buried in
 * the siting view, among 25 correctly-written `<Link>`s.
 *
 * So the wrapper is the only `next/link` importer in the app, and an ESLint
 * `no-restricted-imports` rule keeps it that way. Import this everywhere else.
 */
export default function Link({ href, ...rest }: ComponentProps<typeof NextLink>) {
  const lang = useLocale();
  const localised = typeof href === 'string' ? localeHref(href, lang) : href;
  return <NextLink href={localised} {...rest} />;
}
