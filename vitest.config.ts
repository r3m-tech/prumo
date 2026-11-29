import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      // Entry points: they only wire the audit to the Action runtime and the CLI arguments.
      exclude: ["src/main.ts", "src/cli.ts"],
      reporter: ["text", "lcov"],
      // Everything is covered: a new check comes with the tests for both its outcomes.
      thresholds: { 100: true },
    },
  },
});
