import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
  ],
  darkMode: "class", // theme flips via the `.dark` class (next-themes)
  theme: {
    extend: {
      colors: {
        // Brand primary. (Token is still named `amber` to avoid renaming every
        // usage; the palette is the "Ember" sunset — burnt coral-orange.)
        // DEFAULT reads on light; `bright`/`light` are accents for dark surfaces.
        amber: {
          // Accent. DEFAULT swaps per theme via --amber (deep coral on light,
          // bright coral on dark) so accent TEXT reads on either canvas. The
          // fixed `dark` shade backs the primary button (white text legible in both).
          DEFAULT: "rgb(var(--amber) / <alpha-value>)",
          bright: "#FB923C", // brighter coral — small graphics / glows
          // These three used to be fixed hexes, and between them they carried
          // the most prominent orange on the site: every primary button, the
          // nav's active item and every page eyebrow. They now flip with the
          // theme like DEFAULT does, so dark mode goes neutral without editing
          // any of the ~60 places that use them.
          light: "rgb(var(--accent-soft) / <alpha-value>)",
          dark: "rgb(var(--accent-strong) / <alpha-value>)",
          on: "rgb(var(--accent-on) / <alpha-value>)", // text ON an accent fill
        },
        // Category accents — one per feature/label, a sunset gradient spread.
        // (Keys kept as-is to avoid renaming usages.)
        // Six distinguishable category accents for the home-page capability
        // tiles. Light mode keeps the sunset spread; dark mode swaps to a cool
        // one, because three of the six were orange and they were a large part
        // of "everything is orange in dark mode". They stay six DIFFERENT hues
        // either way — flattening them to grey would make the tiles unreadable.
        cat: {
          blue: "rgb(var(--cat-blue) / <alpha-value>)",
          teal: "rgb(var(--cat-teal) / <alpha-value>)",
          violet: "rgb(var(--cat-violet) / <alpha-value>)",
          green: "rgb(var(--cat-green) / <alpha-value>)",
          gold: "rgb(var(--cat-gold) / <alpha-value>)",
          rose: "rgb(var(--cat-rose) / <alpha-value>)",
        },
        // Theme surfaces + text — driven by CSS vars (see globals.css :root/.dark)
        // so a single class swap re-themes the whole site. Alpha preserved via
        // the rgb(var(--x) / <alpha-value>) pattern.
        ink: "rgb(var(--ink) / <alpha-value>)", // nav, hero, dark bands
        // CAUTION: this collides with Tailwind's `text-base` FONT-SIZE utility.
        // Unprefixed it is harmless (colour utilities emit in key order, so
        // `text-muted` lands after `text-base` and wins), but a responsive
        // variant like `sm:text-base` is emitted later than every plain
        // utility and will hijack `color`, painting text the page background.
        // Use an explicit size (`sm:text-[0.9375rem]`) instead.
        base: "rgb(var(--base) / <alpha-value>)", // page background
        panel: "rgb(var(--panel) / <alpha-value>)", // cards / surfaces
        elevated: "rgb(var(--elevated) / <alpha-value>)", // raised / inputs / hovers
        line: "rgb(var(--line) / <alpha-value>)", // borders / dividers
        fg: "rgb(var(--fg) / <alpha-value>)", // primary text
        muted: "rgb(var(--muted) / <alpha-value>)", // secondary text
        faint: "rgb(var(--faint) / <alpha-value>)", // tertiary / hints
        // Semantic data colors
        ok: "#17B26A",
        warn: "#F79009",
        danger: "#F04438",
        flow: "#2E90FA",
      },
      fontFamily: {
        // Inter everywhere — wired to the next/font variable in app/layout.tsx.
        display: ["var(--font-body)", "system-ui", "-apple-system", "sans-serif"],
        sans: ["var(--font-body)", "system-ui", "-apple-system", "sans-serif"],
        mono: ["var(--font-body)", "system-ui", "sans-serif"],
        /* Bijli Baba's two faces, loaded in app/layout.tsx. `baba` is his NAME
           and nothing else - it is a display weight with Urdu metrics and it is
           not body copy. `baba-say` is what he says. Neither is the site voice;
           anything not spoken by him stays Inter. */
        baba: ["var(--font-baba-name)", "var(--font-body)", "sans-serif"],
        "baba-say": ["var(--font-baba-say)", "Georgia", "serif"],
        // Nastaliq, for the toggle's own label and anywhere Urdu needs naming
        // explicitly rather than inheriting from html[lang="ur"].
        urdu: ["var(--font-urdu)", "Noto Nastaliq Urdu", "serif"],
      },
      maxWidth: {
        // Wide enough that a modern laptop reads as edge-to-edge, while a
        // large desktop still keeps a margin. Nav, footer and every page that
        // uses .container-wide share it, so all left edges line up.
        content: "1560px",
      },
      boxShadow: {
        // Token-driven so it cannot reintroduce orange on a dark page. Nothing
        // uses this after the explore rewrite; kept for the ring alone.
        glow: "0 0 0 1px rgb(var(--amber) / 0.22), 0 8px 26px -8px rgb(var(--amber) / 0.30)",
        panel: "0 1px 2px rgba(15,23,41,0.04), 0 12px 30px -18px rgba(15,23,41,0.16)",
      },
      backgroundImage: {
        "grid-lines":
          "linear-gradient(rgba(15,23,41,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(15,23,41,0.04) 1px, transparent 1px)",
        "radial-brand":
          "radial-gradient(60% 60% at 50% 0%, rgb(var(--bloom-a) / 0.14) 0%, rgb(var(--bloom-a) / 0) 70%)",
      },
      backgroundSize: {
        grid: "48px 48px",
      },
      keyframes: {
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(12px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "pulse-node": {
          "0%, 100%": { opacity: "1", transform: "scale(1)" },
          "50%": { opacity: "0.55", transform: "scale(0.82)" },
        },
        dash: {
          to: { "stroke-dashoffset": "-24" },
        },
      },
      animation: {
        "fade-up": "fade-up 0.5s ease-out both",
        "pulse-node": "pulse-node 2.4s ease-in-out infinite",
        dash: "dash 1s linear infinite",
      },
    },
  },
  plugins: [],
};

export default config;
