/// <reference types="vitest" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      // The offline service worker is a second entry, served at a fixed /sw.js.
      input: { main: "index.html", sw: "src/sw/sw.ts" },
      output: { entryFileNames: (chunk) => (chunk.name === "sw" ? "sw.js" : "assets/[name]-[hash].js") },
    },
  },
  // Shared by both sets of tests; vitest.workspace.ts says which run in jsdom and which in Node.
  test: {
    globals: true,
    setupFiles: ["tests/app/setup.ts"],
  },
});
