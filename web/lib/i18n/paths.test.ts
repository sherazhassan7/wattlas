import { describe, expect, it } from 'vitest';

import { localeHref, localeOf, stripLocale, switchLocale } from './paths';

describe('localeHref', () => {
  it('leaves English paths alone', () => {
    expect(localeHref('/bill', 'en')).toBe('/bill');
    expect(localeHref('/', 'en')).toBe('/');
  });

  it('prefixes Urdu paths', () => {
    expect(localeHref('/bill', 'ur')).toBe('/ur/bill');
    expect(localeHref('/bill/chat', 'ur')).toBe('/ur/bill/chat');
  });

  it('maps the root to the bare locale, not a trailing slash', () => {
    expect(localeHref('/', 'ur')).toBe('/ur');
  });

  /* Called twice by accident — a wrapped <Link> inside another wrapped <Link>'s
     href, say — this must not produce /ur/ur/bill. */
  it('is idempotent', () => {
    expect(localeHref(localeHref('/bill', 'ur'), 'ur')).toBe('/ur/bill');
    expect(localeHref('/ur/bill', 'en')).toBe('/bill');
  });

  /* why-grid-fails links to /explore?view=forecast. Dropping the query lands
     the reader on the wrong console tab. */
  it('preserves query and hash', () => {
    expect(localeHref('/explore?view=forecast', 'ur')).toBe('/ur/explore?view=forecast');
    expect(localeHref('/about#team', 'ur')).toBe('/ur/about#team');
    expect(localeHref('/a?b=1#c', 'ur')).toBe('/ur/a?b=1#c');
  });

  it('does not touch anything that leaves the site', () => {
    for (const href of ['https://x.com', 'mailto:a@b.c', 'tel:+92', '#main', '//cdn.x/y']) {
      expect(localeHref(href, 'ur')).toBe(href);
    }
  });

  it('leaves relative hrefs alone', () => {
    expect(localeHref('bill', 'ur')).toBe('bill');
  });
});

describe('stripLocale', () => {
  /* The important one. Under the rewrite, usePathname() may hand back either
     form for the same page, so all three must collapse to one. */
  it('accepts bare, /en and /ur forms alike', () => {
    expect(stripLocale('/bill')).toBe('/bill');
    expect(stripLocale('/en/bill')).toBe('/bill');
    expect(stripLocale('/ur/bill')).toBe('/bill');
  });

  it('collapses a bare locale to the root', () => {
    expect(stripLocale('/ur')).toBe('/');
    expect(stripLocale('/en')).toBe('/');
    expect(stripLocale('/')).toBe('/');
  });

  /* "urdu-something" is not a locale segment. */
  it('does not strip a path that merely starts with the letters', () => {
    expect(stripLocale('/urban')).toBe('/urban');
    expect(stripLocale('/energy')).toBe('/energy');
  });
});

describe('localeOf', () => {
  it('reads the locale off a path, defaulting to English', () => {
    expect(localeOf('/ur/bill')).toBe('ur');
    expect(localeOf('/en/bill')).toBe('en');
    expect(localeOf('/bill')).toBe('en');
  });
});

describe('switchLocale', () => {
  it('keeps you on the same page in the other language', () => {
    expect(switchLocale('/bill/chat', 'ur')).toBe('/ur/bill/chat');
    expect(switchLocale('/ur/bill/chat', 'en')).toBe('/bill/chat');
    expect(switchLocale('/en/bill/chat', 'ur')).toBe('/ur/bill/chat');
  });

  it('handles the home page both ways', () => {
    expect(switchLocale('/', 'ur')).toBe('/ur');
    expect(switchLocale('/ur', 'en')).toBe('/');
  });
});
