import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Brand amber. DEFAULT is the on-light accent (#C47E25) so amber text
        // and fills both meet contrast on the paper theme; `bright` is the vivid
        // logo amber, reserved for glows/graphics.
        amber: {
          DEFAULT: "#C47E25",
          bright: "#E8A13C",
          light: "#F2B860",
          dark: "#A8651A",
        },
        ink: "#1A1812",
        // Light / paper surfaces
        base: "#F4F0E7", // page background (paper)
        panel: "#FCFAF4", // cards / panels (paper-card)
        elevated: "#FBF6EC", // raised panels, inputs
        line: "#E6E0D2", // borders / dividers (paper-line)
        // Text
        fg: "#211F1A", // primary text (near-black warm)
        muted: "#57534A", // secondary text
        faint: "#8A8576", // tertiary / hints
        // Semantic data colors (tuned for light backgrounds)
        ok: "#15803D",
        warn: "#B45309",
        danger: "#DC2626",
        flow: "#0369A1",
      },
      fontFamily: {
        // Wired to next/font CSS variables in app/layout.tsx
        display: ["var(--font-display)", "Georgia", "Times New Roman", "serif"],
        sans: ["var(--font-body)", "system-ui", "-apple-system", "sans-serif"],
        // No monospace in the system — alias to the body sans so any stray
        // `font-mono` class never renders a dotted/monospaced zero.
        mono: ["var(--font-body)", "system-ui", "sans-serif"],
      },
      maxWidth: {
        content: "1200px",
      },
      boxShadow: {
        glow: "0 0 0 1px rgba(232,161,60,0.35), 0 6px 22px -6px rgba(232,161,60,0.5)",
        panel: "0 1px 2px rgba(26,24,18,0.04), 0 10px 28px -16px rgba(26,24,18,0.18)",
      },
      backgroundImage: {
        "grid-lines":
          "linear-gradient(rgba(26,24,18,0.045) 1px, transparent 1px), linear-gradient(90deg, rgba(26,24,18,0.045) 1px, transparent 1px)",
        "radial-amber":
          "radial-gradient(60% 60% at 50% 0%, rgba(232,161,60,0.16) 0%, rgba(232,161,60,0) 70%)",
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
