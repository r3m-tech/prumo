import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      // Entry points: they only wire the audit to the Action runtime and the CLI arguments.
      exclude: ["src/main.ts", "src/cli.ts"],
      reporter: ["text", "lcov"],
      // Just under today's numbers: CI fails if coverage drops.
      thresholds: { lines: 98, statements: 98, functions: 98, branches: 90 },
    },
  },
});
