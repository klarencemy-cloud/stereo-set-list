import { defineWorkspace } from "vitest/config";

// The checks that need a real browser (npm run check:covered). Apart from the other tests, so those run without Chrome.
export default defineWorkspace([
  {
    test: {
      name: "browser",
      environment: "node",
      include: ["tests/browser/**/*.test.ts"],
      testTimeout: 30_000,
      hookTimeout: 60_000,
    },
  },
]);
