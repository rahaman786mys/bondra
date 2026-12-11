import { defineConfig } from "vite";
import { cpSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import { preprodEnv } from "./scripts/preprod-env.mjs";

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

const uiRoot = fileURLToPath(new URL("./", import.meta.url));

// GitHub Pages serves the app from /<repo>/, so the project-page build needs a
// base path; local `just frontend` keeps "/".
export default defineConfig(() => {
  const { blockfrostKey, koiosUrl } = preprodEnv(uiRoot);
  const githubPages = Boolean(process.env.GITHUB_PAGES);
  const publicDir = resolve(uiRoot, "public");
  const deploymentFile = resolve(publicDir, "deployment.json");

  // Browsers cannot call either indexer directly (no CORS headers). `just
  // frontend` and `just dev` proxy server-side; deployment.json only names the
  // proxy paths. The Blockfrost key is injected here, in the dev/preview
  // server — never in the client bundle or the public deployment file.
  const proxy = {
    "/koios": {
      target: koiosUrl,
      changeOrigin: true,
      rewrite: (path: string) => path.replace(/^\/koios/, ""),
    },
    ...(blockfrostKey ? { "/blockfrost": {
      target: "https://cardano-preprod.blockfrost.io/api/v0",
      changeOrigin: true,
      rewrite: (path: string) => path.replace(/^\/blockfrost/, ""),
      headers: { project_id: blockfrostKey },
    } } : {}),
  };

  return {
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
      ...(githubPages ? [{
        name: "bondra-pages-public-assets",
        apply: "build" as const,
        writeBundle({ dir }: { dir?: string }) {
          if (!dir) throw new Error("The Pages build requires an output directory.");
          cpSync(publicDir, dir, {
            recursive: true,
            filter: (source) => source !== deploymentFile,
          });
        },
      }] : []),
    ],
    base: githubPages ? "/bondra/" : "/",
    server: { port: 5173, proxy },
    preview: { port: 4173, proxy },
    build: { target: "es2022", sourcemap: false, chunkSizeWarningLimit: 4096, copyPublicDir: !githubPages },
  };
});
