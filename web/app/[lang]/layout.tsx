import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/react";
import {
  Baloo_Bhaijaan_2,
  Inter,
  Noto_Nastaliq_Urdu,
  Source_Serif_4,
} from "next/font/google";
import "maplibre-gl/dist/maplibre-gl.css";
import "../globals.css";
import { SITE } from "@/lib/site";
import { Nav } from "@/components/nav";
import { Footer } from "@/components/footer";
import { BabaBanner } from "@/components/baba-banner";
import { ThemeProvider } from "@/components/theme-provider";
import { LOCALES, dirOf, type Locale } from "@/lib/i18n/config";
import { LocaleProvider } from "@/lib/i18n/locale-context";
import { getDictionary } from "@/lib/i18n/dictionaries";

// Inter drives both headings and body (see tailwind.config.ts fontFamily).
const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-body",
  display: "swap",
});

/* Bijli Baba's two faces. Both are loaded here so next/font can self-host and
   preload them, but NEITHER is applied to anything by default: they are bound
   to CSS variables and used only inside the assistant. The site's voice is
   still Inter.

   Baloo Bhaijaan 2 carries his name and nothing else. It is a display weight
   with real Urdu support, and it has very tall vertical metrics because it
   holds Urdu marks - so wherever it is set, line-height is stated explicitly
   rather than left to the font.

   Source Serif 4 is what he says. A serif makes the advice read as considered
   rather than generated, which is the entire point of giving him a voice. */
const baloo = Baloo_Bhaijaan_2({
  // "arabic" is not decoration. The comment above has always called this the
  // face "with real Urdu support", but it was loaded latin-only, so next/font
  // subsetted the Arabic glyphs straight out and "بجلی بابا" in his own display
  // face fell back to a system font. One word, and his name renders.
  subsets: ["latin", "arabic"],
  weight: ["800"],
  variable: "--font-baba-name",
  display: "swap",
});

const sourceSerif = Source_Serif_4({
  subsets: ["latin"],
  weight: ["400", "600"],
  style: ["normal", "italic"],
  variable: "--font-baba-say",
  display: "swap",
});

/**
 * Urdu, in Nastaliq.
 *
 * Until now `--urdu` was a bare local font-family reference scoped to bill.css:
 * "Noto Nastaliq Urdu", then a fallback, then Inter. No @font-face, no link, no
 * file in public/ — so on any device without the font installed, which is most
 * Android and iOS, every Urdu string on the site was already rendering in
 * Inter's fallback. This is the first time the face is actually fetched.
 *
 * `preload: false` deliberately: it is a large face, and an English reader must
 * not pay for it. next/font only emits the preload link for fonts the rendered
 * tree actually uses, and the variable is attached to <html> only under Urdu.
 */
const nastaliq = Noto_Nastaliq_Urdu({
  subsets: ["arabic"],
  weight: ["400", "600"],
  variable: "--font-urdu",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
});

/**
 * Both locales, pre-rendered.
 *
 * Declared on the layout rather than on each page: a layout's params cover every
 * descendant segment, so this one declaration gives 10 pages x 2 locales = 20
 * static HTML files. `dynamicParams = false` means anything that is not `en` or
 * `ur` 404s instead of being rendered on demand.
 *
 * NOTE for whoever reads the build output next: adding this changes the legend
 * from `o (Static)` to `* (SSG)`. That is not a regression to dynamic
 * rendering - the pages are still pre-rendered at build time. Check that the
 * HTML files exist under .next/server/app/{en,ur}/ rather than reading the
 * symbol.
 */
export const dynamicParams = false;

export function generateStaticParams() {
  return LOCALES.map((lang) => ({ lang }));
}

export const metadata: Metadata = {
  metadataBase: new URL("https://wattlas.org"),
  title: {
    default: `${SITE.name} · ${SITE.tagline}`,
    template: `%s · ${SITE.name}`,
  },
  description: SITE.description,
  openGraph: {
    title: `${SITE.name} · ${SITE.tagline}`,
    description: SITE.description,
    url: "/",
    siteName: SITE.name,
    type: "website",
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
  },
};

// What Google reads when deciding whether to show a site logo in search
// results. app/icon.png is served at /icon.png (512x512, square).
const orgJsonLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: SITE.name,
  url: "https://wattlas.org",
  logo: "https://wattlas.org/icon.png",
};

export default function RootLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: { lang: Locale };
}) {
  const lang = params.lang;
  const d = getDictionary(lang);
  /* Server-rendered, so unlike the theme there is no first-paint flash and no
     `mounted` flag: the direction is known before a single byte is sent. */
  return (
    <html
      lang={lang}
      dir={dirOf(lang)}
      className={[
        inter.variable,
        baloo.variable,
        sourceSerif.variable,
        // Only under Urdu: attaching the variable is what makes next/font
        // consider the face "used" and emit its preload.
        lang === "ur" ? `${nastaliq.variable} lang-ur` : "",
      ]
        .filter(Boolean)
        .join(" ")}
      suppressHydrationWarning
    >
      <body className="min-h-dvh flex flex-col">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }}
        />
        <LocaleProvider lang={lang}>
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem={false}
          disableTransitionOnChange
        >
          {/* Skip link for keyboard users (a11y) */}
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[1000] focus:rounded-lg focus:bg-amber focus:px-4 focus:py-2 focus:text-white"
          >
            {d.common.skipToContent}
          </a>
          <Nav t={d.common.nav} />
          <main id="main" className="flex-1 pt-20 sm:pt-[88px]">
            {children}
          </main>
          <Footer t={d.common} />
          {/* Fixed to the foot of the viewport, so it sits outside the document
              flow and cannot push the layout around. Inside ThemeProvider
              because it uses the theme tokens. */}
          <BabaBanner t={d.common.banner} />
        </ThemeProvider>
        </LocaleProvider>
        <Analytics />
      </body>
    </html>
  );
}
