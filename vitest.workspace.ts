import { defineWorkspace } from "vitest/config";

// Two sets of tests (a third, tests/browser, needs Chrome: vitest.browser.workspace.ts): the app's run in a pretend browser (jsdom), everything else in plain Node.
// Each set names its environment outright. Choosing it by matching file paths (environmentMatchGlobs) failed whenever a
// Windows terminal spelled the folder "c:" and Vitest "C:": the app's tests then ran with no browser, and all failed.
export default defineWorkspace([
  {
    extends: "./vite.config.ts",
    test: { name: "app", environment: "jsdom", setupFiles: ["tests/app/setup.ts"], include: ["tests/app/**/*.test.{ts,tsx}"] },
  },
  {
    extends: "./vite.config.ts",
    test: { name: "node", environment: "node", include: ["tests/**/*.test.{ts,tsx}"], exclude: ["tests/app/**", "tests/browser/**"] },
  },
]);
