import express, { type Express } from "express";
import fs from "fs";
import path from "path";
import { deliveryFromEnv, type Delivery } from "./objectStore/delivery";
import { keepFingerprinted, packedAssets } from "./packedAssets";

export function serveStatic(app: Express) {
  const distPath = path.resolve(process.cwd(), "dist", "public");

  // Use a middleware to check if dist/public exists before trying to serve
  app.use((req, res, next) => {
    const userAgent = (req.headers["user-agent"] || "").toLowerCase();
    const isHealthcheck = req.path === "/health" || (req.path === "/" && (!req.headers.accept?.includes("text/html") || !userAgent || userAgent.includes("replit") || userAgent.includes("healthcheck")));

    // Always prioritize the healthcheck route defined in index.ts
    if (isHealthcheck) {
      return next();
    }

    if (process.env.NODE_ENV === "production" && !fs.existsSync(distPath)) {
      if (req.path === "/") {
        return res.status(200).send("Frontier server running (Build in progress)");
      }
    }
    next();
  });

  // Task 3: Production static serving
  // Large files from object storage, only when ASSET_ORIGIN is set and storage answers correctly (docs/OBJECT_STORAGE.md).
  let storage: Delivery | null = null;
  void deliveryFromEnv(distPath).then((d) => { storage = d; if (d) console.log("[assets]", JSON.stringify(d.status())); });
  app.use((req, res, next) => (storage ? storage.handler(req, res, next) : next()));
  app.use(packedAssets(distPath));
  app.use(express.static(distPath, { setHeaders: keepFingerprinted }));

  app.get("/{*path}", (req, res, next) => {
    const pathName = req.path;
    // Skip fallback for API and files with dots
    if (
      pathName.startsWith("/api") ||
      pathName.split("/").pop()?.includes(".")
    ) {
      return next();
    }

    const indexPath = path.resolve(distPath, "index.html");
    if (fs.existsSync(indexPath)) {
      res.sendFile(indexPath);
    } else {
      // Respond 200 even if index.html is missing to pass healthchecks during build
      res.status(200).send("Frontier server running (Build in progress)");
    }
  });
}
