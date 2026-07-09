import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Brand primary. (Token is still named `amber` to avoid renaming every
        // usage; the palette is the "Ember" sunset — burnt coral-orange.)
        // DEFAULT reads on light; `bright`/`light` are accents for dark surfaces.
        amber: {
          DEFAULT: "#C2410C", // burnt coral-orange primary on light
          bright: "#F97316", // vivid orange — small graphics / glows
          light: "#FDBA74", // soft orange — text on dark surfaces
          dark: "#9A3412", // hover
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
        ink: "#17110F", // warm near-black — nav, hero, dark bands
        // Warm light surfaces (dusk paper)
        base: "#FAF7F3", // page background
        panel: "#FFFFFF", // cards / surfaces
        elevated: "#F4EDE7", // raised panels, inputs, hovers
        line: "#EAE1DA", // borders / dividers
        // Text
        fg: "#0F1729", // primary text (slate near-black)
        muted: "#4A5567", // secondary text
        faint: "#8B95A7", // tertiary / hints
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
        content: "1200px",
      },
      boxShadow: {
        glow: "0 0 0 1px rgba(194,65,12,0.16), 0 8px 24px -8px rgba(194,65,12,0.28)",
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
