import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import path from "path";
import fs from "node:fs";
import { brotliCompress, constants } from "node:zlib";
import { promisify } from "node:util";
import { fileURLToPath } from "url";
import { labProxyBypass } from "./server/continuumLab/labProxy";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** Leaves a compressed copy beside every script and style, so the server never has to compress one while people wait. */
const compressedCopies = () => ({
  name: "compressed-copies",
  apply: "build" as const,
  async writeBundle(options: { dir?: string }, bundle: Record<string, unknown>) {
    const pack = promisify(brotliCompress);
    await Promise.all(Object.keys(bundle).filter((f) => /\.(js|css)$/.test(f)).map(async (f) => {
      const file = path.join(options.dir!, f), body = await fs.promises.readFile(file);
      if (body.length > 1024) await fs.promises.writeFile(`${file}.br`, await pack(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 10, [constants.BROTLI_PARAM_SIZE_HINT]: body.length } }));
    }));
  },
});

export default defineConfig({
  plugins: [
    react(),
    compressedCopies(),
    nodePolyfills({
      include: ["buffer", "crypto", "stream", "events", "util", "process"],
      globals: { Buffer: true, global: true, process: true },
    }),
  ],
  root: path.resolve(__dirname, "client"),
  // Load .env from the package root (same file the server reads) rather than
  // from `client/`. Only VITE_-prefixed vars are exposed to the browser bundle.
  envDir: __dirname,
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "client", "src"),
      "@shared": path.resolve(__dirname, "shared"),
      "@assets": path.resolve(__dirname, "attached_assets"),
    },
  },
  build: {
    outDir: path.resolve(__dirname, "dist/public"),
    emptyOutDir: true,
    // Explicit, conservative target for mobile-browser reach — Vite's own
    // default already tracks modern "baseline" browsers, but pinning this
    // gives a documented, deliberate floor rather than an implicit one that
    // shifts with Vite version bumps.
    target: "es2020",
  },
  server: {
    host: "0.0.0.0",
    port: process.env.PORT ? parseInt(process.env.PORT) : 3000,
    allowedHosts: true,
    // HMR: if running behind an HTTPS reverse proxy (Replit, Lightning.ai, etc.)
    // set VITE_HMR_CLIENT_PORT=443 in .env to override; defaults to the dev server port.
    ...(process.env.VITE_HMR_CLIENT_PORT
      ? {
          hmr: {
            path: "/vite-hmr",
            clientPort: parseInt(process.env.VITE_HMR_CLIENT_PORT),
            protocol: process.env.VITE_HMR_PROTOCOL ?? "wss",
          },
        }
      : {}),
    proxy: {
      // Continuum Lab preview (docs/continuum-lab): set CONTINUUM_LAB_API=http://127.0.0.1:5110.
      "/api/dev/continuum": {
        target: process.env.CONTINUUM_LAB_API ?? "http://0.0.0.0:5000",
        changeOrigin: true,
        bypass: labProxyBypass,
      },
      "/api": {
        target: "http://0.0.0.0:5000",
        changeOrigin: true,
      },
      "/nft": {
        target: "http://0.0.0.0:5000",
        changeOrigin: true,
      },
      "/faction": {
        target: "http://0.0.0.0:5000",
        changeOrigin: true,
      },
      "/ws": {
        target: "ws://0.0.0.0:5000",
        ws: true,
        changeOrigin: true,
      },
    },
  },
});
