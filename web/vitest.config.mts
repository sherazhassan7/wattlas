import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

// The bill/solar engines are pure TypeScript with JSON fixtures, so no DOM
// environment is needed. The alias mirrors tsconfig's "@/*": ["./*"].
//
// The `app/**` entry is for renderer tests that use `renderToStaticMarkup`,
// which needs no DOM either - it returns a string. The chat bubble is the one
// place where HOW a figure is drawn is a correctness question rather than a
// styling one, because the provenance label used to be printed as a word
// inside the sentence ("426estimated units").
export default defineConfig({
  resolve: { alias: { "@": resolve(import.meta.dirname, ".") } },
  // tsconfig says jsx: "preserve" because Next does its own transform. Vitest
  // has no Next in front of it, so it needs telling which JSX runtime to use.
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    include: ["lib/**/*.test.ts", "app/**/*.test.{ts,tsx}"],
    environment: "node",
  },
});
