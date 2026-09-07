import 'server-only';

import type { Locale } from '../config';

import { common as enCommon } from './en/common';
import { about as enAbout } from './en/about';
import { contact as enContact } from './en/contact';
import { home as enHome } from './en/home';
import { bill as enBill } from './en/bill';
import { facts as enFacts } from './en/facts';
import { failures as enFailures } from './en/failures';
import { common as urCommon } from './ur/common';
import { about as urAbout } from './ur/about';
import { contact as urContact } from './ur/contact';
import { home as urHome } from './ur/home';
import { bill as urBill } from './ur/bill';
import { facts as urFacts } from './ur/facts';
import { failures as urFailures } from './ur/failures';

/**
 * The dictionary for a locale.
 *
 * Plain property access at the call site (`d.home.hero.lede`), not a
 * `t('home.hero.lede')` string lookup. A string key throws away the one thing
 * that will actually keep two languages in sync across hundreds of strings:
 * `ur` is typed as the `en` shape, so a missing or renamed key is a build
 * error rather than a blank space somebody notices in production.
 *
 * `server-only` because server components are the primary consumers. Client
 * components receive the slice they need as a prop.
 */
const DICTS = {
  en: { common: enCommon, home: enHome, bill: enBill, facts: enFacts, failures: enFailures, about: enAbout, contact: enContact },
  ur: { common: urCommon, home: urHome, bill: urBill, facts: urFacts, failures: urFailures, about: urAbout, contact: urContact },
} as const;

export type Dictionary = (typeof DICTS)['en'];

export function getDictionary(lang: Locale): Dictionary {
  return DICTS[lang];
}
