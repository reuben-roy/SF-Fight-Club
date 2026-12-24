import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

import { fightApi } from "./server/api-plugin.js";

const shim = (name: string): string => fileURLToPath(new URL(`./src/shims/${name}`, import.meta.url));

export default defineConfig({
  plugins: [react(), fightApi(), {
    name: "fight-club-browser-boundary",
    apply: "build",
    generateBundle(_options, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type !== "chunk") continue;
        const privateModule = Object.keys(output.modules).find((id) =>
          id.includes("/apps/web/server/") || id.includes("/packages/orchestrator/") ||
          id.includes("/@sf-fight-club/orchestrator/"),
        );
        if (privateModule || output.code.includes("OPENCODE_GO_KEY")) {
          this.error("Keep OpenCode Go credentials and orchestrator imports in server/api-plugin.ts.");
        }
      }
    },
  }],
  server: { port: 5173 },
  preview: { port: 4173, strictPort: true },
  build: {
    target: "es2022",
    rollupOptions: { output: { manualChunks: { react: ["react", "react-dom/client"] } } },
  },
  resolve: {
    // The engine and schema barrels import Node-only helpers for their CLI and
    // test loaders. The app only uses pure helpers, so point those modules at
    // small browser shims instead of shipping Node builtins to the browser.
    alias: {
      "node:path": shim("node-path.ts"),
      "node:url": shim("node-url.ts"),
      "node:fs": shim("node-fs.ts"),
    },
  },
});
