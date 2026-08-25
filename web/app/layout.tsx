import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/react";
import { Baloo_Bhaijaan_2, Inter, Source_Serif_4 } from "next/font/google";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import { SITE } from "@/lib/site";
import { Nav } from "@/components/nav";
import { Footer } from "@/components/footer";
import { BabaBanner } from "@/components/baba-banner";
import { ThemeProvider } from "@/components/theme-provider";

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
  subsets: ["latin"],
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
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${baloo.variable} ${sourceSerif.variable}`}
      suppressHydrationWarning
    >
      <body className="min-h-dvh flex flex-col">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }}
        />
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
            Skip to content
          </a>
          <Nav />
          <main id="main" className="flex-1 pt-20 sm:pt-[88px]">
            {children}
          </main>
          <Footer />
          {/* Fixed to the foot of the viewport, so it sits outside the document
              flow and cannot push the layout around. Inside ThemeProvider
              because it uses the theme tokens. */}
          <BabaBanner />
        </ThemeProvider>
        <Analytics />
      </body>
    </html>
  );
}
