import { redirect } from 'next/navigation';

import type { Locale } from '@/lib/i18n/config';

/**
 * The photo route, folded into /bill.
 *
 * Uploading a document is now the FIRST thing /bill asks for, so a separate
 * page for it is a second door into the same room — and the three-way nav
 * between form, photo and chat was itself part of what made this confusing:
 * three ways in, presented as equals, when one of them is the fast path and the
 * others are fallbacks.
 *
 * Kept as a redirect rather than deleted. The address has been linked from the
 * chat, from the old nav and from anywhere a household pasted it, and a 404 is
 * a worse answer than the page they wanted.
 */
export default function PhotoPage({ params }: { params: { lang: Locale } }) {
  redirect(params.lang === 'en' ? '/bill' : `/${params.lang}/bill`);
}
