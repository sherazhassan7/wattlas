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
          light: "#FDBA74", // soft coral — text on dark surfaces (both themes)
          dark: "#C2410C", // primary-button background (fixed, both themes)
        },
        // Category accents — one per feature/label, a sunset gradient spread.
        // (Keys kept as-is to avoid renaming usages.)
        cat: {
          blue: "#F97316", // orange
          teal: "#EC4899", // pink
          violet: "#A855F7", // violet
          green: "#F59E0B", // gold
          gold: "#EA580C", // burnt orange
          rose: "#F43F5E", // rose
        },
        // Theme surfaces + text — driven by CSS vars (see globals.css :root/.dark)
        // so a single class swap re-themes the whole site. Alpha preserved via
        // the rgb(var(--x) / <alpha-value>) pattern.
        ink: "rgb(var(--ink) / <alpha-value>)", // nav, hero, dark bands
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
      },
      maxWidth: {
        // Wide enough that a modern laptop reads as edge-to-edge, while a
        // large desktop still keeps a margin. Nav, footer and every page that
        // uses .container-wide share it, so all left edges line up.
        content: "1560px",
      },
      boxShadow: {
        glow: "0 0 0 1px rgba(249,115,22,0.22), 0 8px 26px -8px rgba(249,115,22,0.40)",
        panel: "0 1px 2px rgba(15,23,41,0.04), 0 12px 30px -18px rgba(15,23,41,0.16)",
      },
      backgroundImage: {
        "grid-lines":
          "linear-gradient(rgba(15,23,41,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(15,23,41,0.04) 1px, transparent 1px)",
        "radial-brand":
          "radial-gradient(60% 60% at 50% 0%, rgba(249,115,22,0.14) 0%, rgba(249,115,22,0) 70%)",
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
