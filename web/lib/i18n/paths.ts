import { DEFAULT_LOCALE, LOCALES, type Locale } from './config';

/**
 * Turning a path into a localised path, and back again.
 *
 * Pure functions with no React and no Next imports, so they are unit-testable
 * and safe to call from a server component, a client component or a route
 * handler alike.
 *
 * THE RULE THIS FILE EXISTS TO ENFORCE
 *
 * Every internal link must carry the reader's locale, or one click drops an
 * Urdu reader back into English. That is not a hypothetical: the site has ~26
 * navigation call sites across 13 files, and one of them is a bare `<a>` buried
 * in the siting view.
 */

const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;

/** The locale segment at the front of a path, if there is one. */
function leadingLocale(pathname: string): Locale | null {
  const seg = pathname.split('/')[1];
  return seg && (LOCALES as readonly string[]).includes(seg) ? (seg as Locale) : null;
}

/**
 * Strip any locale prefix, giving the canonical path.
 *
 * Accepts `/bill`, `/en/bill` AND `/ur/bill`, all returning `/bill`. Accepting
 * `/en/` matters: under a rewrite, `usePathname()` can report the internal
 * `/en/bill` on the server render and the public `/bill` after hydration, so
 * anything comparing paths must be blind to which one it got.
 */
export function stripLocale(pathname: string): string {
  const lang = leadingLocale(pathname);
  if (!lang) return pathname || '/';
  const rest = pathname.slice(lang.length + 1);
  return rest === '' ? '/' : rest;
}

/** The locale a path is asking for, defaulting to English. */
export function localeOf(pathname: string): Locale {
  return leadingLocale(pathname) ?? DEFAULT_LOCALE;
}

/**
 * Point an internal href at a locale.
 *
 * Idempotent, so passing an already-prefixed path through twice is harmless.
 * Leaves anything with a scheme, a protocol-relative prefix or a bare hash
 * alone. Preserves query and hash, which is not decorative: `why-grid-fails`
 * links to `/explore?view=forecast` and losing the query would land the reader
 * on the wrong console tab.
 */
export function localeHref(href: string, lang: Locale): string {
  if (!href || EXTERNAL.test(href)) return href;
  if (!href.startsWith('/')) return href;

  const [pathAndQuery, hash] = splitOnce(href, '#');
  const [path, query] = splitOnce(pathAndQuery, '?');

  const canonical = stripLocale(path);
  const prefixed =
    lang === DEFAULT_LOCALE ? canonical : canonical === '/' ? `/${lang}` : `/${lang}${canonical}`;

  return prefixed + (query ? `?${query}` : '') + (hash ? `#${hash}` : '');
}

/** The same path in the other language. Used by the toggle. */
export function switchLocale(pathname: string, to: Locale): string {
  return localeHref(stripLocale(pathname), to);
}

function splitOnce(value: string, sep: string): [string, string | undefined] {
  const i = value.indexOf(sep);
  return i === -1 ? [value, undefined] : [value.slice(0, i), value.slice(i + 1)];
}
