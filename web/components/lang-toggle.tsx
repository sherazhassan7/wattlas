"use client";

import { usePathname } from "next/navigation";
import NextLink from "next/link";

import { switchLocale } from "@/lib/i18n/paths";
import { useLocale } from "@/lib/i18n/locale-context";

/**
 * English ⇄ Urdu.
 *
 * A real `<Link>`, not a button: it is crawlable, middle-clickable, and carries
 * hreflang value. It uses `next/link` directly and deliberately — this is the
 * one control whose whole job is to leave the current locale, so routing it
 * through the locale-aware wrapper would re-prefix the href it just computed.
 * (The link-discipline test exempts this file for that reason.)
 *
 * WHY NO `mounted` FLAG
 *
 * The theme toggle needs one because the theme lives in localStorage and is
 * unknown until after hydration. The locale is in the URL, so the server
 * already knows it: there is nothing to flash and nothing to mismatch.
 *
 * WHY THE LABEL IS IN THE TARGET LANGUAGE
 *
 * A reader who cannot read the current language needs to recognise the way out.
 * Showing "اردو" while on the English site is the signal; showing "English"
 * there would be describing what they are already looking at. `lang` and
 * `hrefLang` are set so a screen reader switches voice for the word.
 *
 * And never a flag. Urdu is a language, not a country.
 */
export function LangToggle({ className = "" }: { className?: string }) {
  const lang = useLocale();
  const other = lang === "en" ? "ur" : "en";
  const pathname = usePathname();

  /* Query strings are dropped on purpose. Reading them needs useSearchParams,
     which opts the route out of static rendering — and the only query on the
     site is ?view=forecast on /explore, which is not translated anyway. */
  const href = switchLocale(pathname ?? "/", other);

  return (
    <NextLink
      href={href}
      hrefLang={other}
      lang={other}
      prefetch={false}
      aria-label={other === "ur" ? "اردو میں دیکھیں" : "View in English"}
      className={[
        "inline-flex h-11 items-center justify-center rounded-lg px-2.5",
        "text-sm font-semibold text-white/80 transition-colors",
        "hover:bg-white/10 hover:text-white",
        other === "ur" ? "font-urdu text-base leading-none" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {other === "ur" ? "اردو" : "English"}
    </NextLink>
  );
}
