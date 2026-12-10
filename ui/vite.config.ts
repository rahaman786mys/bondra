import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { nodePolyfills } from "vite-plugin-node-polyfills";

// The UI imports the off-chain library from its build output: run
// `just -f off-chain/Justfile build` first (the top-level `just build` does).
//
// @meshsdk/core-cst imports node's crypto/stream at module scope (key
// derivation utilities the browser never calls; CIP-30 wallets sign), so the
// bundle polyfills those modules rather than failing the build.
//
// Some dependencies (e.g. axios, pulled in transitively from the off-chain
// package's node_modules) live outside this Vite root; the polyfill plugin
// injects `shims/*` imports into them, so alias those shim specifiers to
// absolute paths that resolve from anywhere.
const shim = (name: string) =>
  fileURLToPath(new URL(`./node_modules/vite-plugin-node-polyfills/shims/${name}`, import.meta.url));

// GitHub Pages serves the app from /<repo>/, so the project-page build needs a
// base path; local `just frontend` keeps "/".
export default defineConfig({
  resolve: {
    alias: [
      { find: "vite-plugin-node-polyfills/shims/global", replacement: shim("global") },
      { find: "vite-plugin-node-polyfills/shims/process", replacement: shim("process") },
      { find: "vite-plugin-node-polyfills/shims/buffer", replacement: shim("buffer") },
    ],
  },
  plugins: [
    react(),
    nodePolyfills({
      include: ["crypto", "stream", "events", "buffer", "util", "process"],
      // Transitively imported code (axios, Mesh internals) expects these
      // globals; the shim specifiers are aliased above so they resolve even
      // from modules outside this Vite root.
      globals: { Buffer: true, global: true, process: true },
      protocolImports: true,
    }),
  ],
  base: process.env.GITHUB_PAGES ? "/bondra/" : "/",
  // Browsers cannot call Koios directly (no CORS headers). `just frontend` and
  // `just dev` proxy /koios to the public preprod endpoint server-side, and the
  // generated deployment.json points the UI at /koios.
  server: {
    port: 5173,
    proxy: {
      "/koios": {
        target: "https://preprod.koios.rest/api/v1",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/koios/, ""),
      },
    },
  },
  preview: {
    port: 4173,
    proxy: {
      "/koios": {
        target: "https://preprod.koios.rest/api/v1",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/koios/, ""),
      },
    },
  },
  build: { target: "es2022", sourcemap: false, chunkSizeWarningLimit: 4096 },
});
