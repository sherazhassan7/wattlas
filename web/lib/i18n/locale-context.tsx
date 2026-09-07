'use client';

import { createContext, useContext } from 'react';

import { DEFAULT_LOCALE, type Locale } from './config';

/**
 * The reader's locale, for client components.
 *
 * Mounted once, in `app/[lang]/layout.tsx`. It is a client provider, but the
 * server-rendered children passed through it as `{children}` stay server
 * components — so this reaches every client component in the tree without
 * threading a prop through a single server one.
 *
 * Server components do not use this. They already have `params.lang`, which is
 * the authority; this only exists because a client component cannot read route
 * params from an ancestor segment.
 */
const LocaleContext = createContext<Locale>(DEFAULT_LOCALE);

export function LocaleProvider({
  lang,
  children,
}: {
  lang: Locale;
  children: React.ReactNode;
}) {
  return <LocaleContext.Provider value={lang}>{children}</LocaleContext.Provider>;
}

export function useLocale(): Locale {
  return useContext(LocaleContext);
}
