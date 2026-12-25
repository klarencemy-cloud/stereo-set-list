import { defineWorkspace } from "vitest/config";

// The checks that need a real browser (npm run check:covered). Apart from the other tests, so those run without Chrome.
// All of them run twice: on a phone set to light and on one set to dark (`newPhone` in tests/browser/chrome.ts).
export default defineWorkspace(
  (["light", "dark"] as const).map((look) => ({
    test: {
      name: look,
      environment: "node",
      include: ["tests/browser/**/*.test.ts"],
      testTimeout: 30_000,
      hookTimeout: 60_000,
      provide: { look },
    },
  })),
);
