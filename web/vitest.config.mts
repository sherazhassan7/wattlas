import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

// The bill/solar engines are pure TypeScript with JSON fixtures, so no DOM
// environment is needed. The alias mirrors tsconfig's "@/*": ["./*"].
export default defineConfig({
  resolve: { alias: { "@": resolve(import.meta.dirname, ".") } },
  test: {
    include: ["lib/**/*.test.ts"],
    environment: "node",
  },
});
