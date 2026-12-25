import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import path from "path";
import { fileURLToPath } from "url";
import { labProxyBypass } from "./server/continuumLab/labProxy";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig({
  plugins: [
    react(),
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
