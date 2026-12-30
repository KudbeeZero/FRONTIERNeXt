// Player-to-player subplot listings: create, cancel and buy.
import type { Express, Request, Response } from "express";
import type { IStorage } from "./storage/interface";

export interface SubParcelListingRouteDeps {
  storage: Pick<IStorage, "createSubParcelListing" | "cancelSubParcelListing" | "buySubParcelListing">;
  broadcast: (message: any) => void;
  markDirty: () => void;
  /** Ties the named player to the session; answers the request itself and returns null when it may not act. */
  authorize: (req: Request, res: Response, playerId: string) => Promise<string | null>;
}

export function registerSubParcelListingRoutes(app: Express, { storage, broadcast, markDirty, authorize }: SubParcelListingRouteDeps): void {
  /** POST /api/sub-parcels/listings — create a listing */
  app.post("/api/sub-parcels/listings", async (req, res) => {
    const { sellerId, subParcelId, askPriceAscend } = req.body;
    if (typeof sellerId !== "string" || !sellerId)       return res.status(400).json({ error: "sellerId required" });
    if (typeof subParcelId !== "string" || !subParcelId) return res.status(400).json({ error: "subParcelId required" });
    try {
      const seller = await authorize(req, res, sellerId);
      if (!seller) return;
      // The price goes through unconverted: storage refuses anything that is not a valid number.
      const result = await storage.createSubParcelListing(seller, subParcelId, askPriceAscend);
      if (result.error) return res.status(400).json({ error: result.error });
      broadcast({ type: "sub_parcel_listed", listing: result.listing });
      res.json({ success: true, listing: result.listing });
    } catch (err) {
      console.error("[listings] createSubParcelListing error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  /** DELETE /api/sub-parcels/listings/:id — cancel a listing */
  app.delete("/api/sub-parcels/listings/:id", async (req, res) => {
    const { id } = req.params;
    const { sellerId } = req.body;
    if (typeof sellerId !== "string" || !sellerId) return res.status(400).json({ error: "sellerId required" });
    try {
      const seller = await authorize(req, res, sellerId);
      if (!seller) return;
      const result = await storage.cancelSubParcelListing(seller, id);
      if (result.error) return res.status(400).json({ error: result.error });
      broadcast({ type: "sub_parcel_listing_cancelled", listingId: id });
      res.json({ success: true });
    } catch (err) {
      console.error("[listings] cancelSubParcelListing error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  /** POST /api/sub-parcels/listings/:id/buy — purchase a listed sub-parcel */
  app.post("/api/sub-parcels/listings/:id/buy", async (req, res) => {
    const { id } = req.params;
    const { buyerId } = req.body;
    if (typeof buyerId !== "string" || !buyerId) return res.status(400).json({ error: "buyerId required" });
    try {
      const buyer = await authorize(req, res, buyerId);
      if (!buyer) return;
      const result = await storage.buySubParcelListing(buyer, id);
      if (result.error) return res.status(400).json({ error: result.error });
      markDirty();
      broadcast({ type: "sub_parcel_sold", listing: result.listing });
      res.json({ success: true, listing: result.listing });
    } catch (err) {
      console.error("[listings] buySubParcelListing error", err);
      res.status(500).json({ error: "Internal server error" });
    }
  });
}
