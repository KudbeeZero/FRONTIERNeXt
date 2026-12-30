import type { Express, Request, Response } from "express";
import { z } from "zod";
import { requireAdminKey } from "../security";
import { listRefundReviews, settleRefundReview, RefundAlreadyRecorded, ReviewNotOpen, type RecoveryItem } from "./recovery";

interface RecoveryRouteDeps {
  authorize: (req: Request, res: Response, claimedId?: string) => Promise<string | null>;
  /** Throws unless the chain confirms the operator's wallet paid this buyer at least the amount under review. */
  verifyRefund: (item: RecoveryItem, refundTxId: string) => Promise<void>;
}

const settlement = z.object({
  txId: z.string().min(1).max(128),
  resolution: z.enum(["refunded", "closed"]),
  refundTxId: z.string().max(128).optional(),
  note: z.string().max(500).optional(),
}).refine((s) => s.resolution !== "refunded" || !!s.refundTxId, "A refund needs its transaction id");

export function registerPurchaseRecoveryRoutes(app: Express, deps: RecoveryRouteDeps): void {
  app.get("/api/purchase-recovery", async (req, res) => {
    try {
      const playerId = await deps.authorize(req, res, typeof req.query.playerId === "string" ? req.query.playerId : undefined);
      if (!playerId) return;
      res.setHeader("Cache-Control", "private, no-store");
      res.json({ items: await listRefundReviews({ playerId }) });
    } catch (error) {
      console.error("[purchase-recovery] list failed", error);
      res.status(500).json({ error: "Could not read your payment reviews" });
    }
  });

  app.get("/api/admin/purchase-recovery", async (req, res) => {
    if (!requireAdminKey(req, res)) return;
    try {
      res.json({ items: await listRefundReviews() });
    } catch (error) {
      console.error("[purchase-recovery] admin list failed", error);
      res.status(500).json({ error: "Could not read payment reviews" });
    }
  });

  app.post("/api/admin/purchase-recovery/resolve", async (req, res) => {
    if (!requireAdminKey(req, res)) return;
    const body = settlement.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.issues[0].message });
    const { txId, resolution, refundTxId, note } = body.data;
    try {
      const [item] = await listRefundReviews({ txId });
      if (!item) return res.status(404).json({ error: "No review for this payment" });
      if (item.state !== "recovery_required") return res.status(409).json({ error: "This review is already settled" });
      const refund = resolution === "refunded" ? refundTxId! : null;
      if (refund) {
        try {
          await deps.verifyRefund(item, refund);
        } catch (error) {
          console.warn(`[purchase-recovery] refund not confirmed txId=${refund} err=${(error as Error).message}`);
          return res.status(402).json({ error: "The chain does not confirm this refund", code: "refund_unverified" });
        }
      }
      await settleRefundReview(item, resolution, refund, note ?? "");
      res.json({ success: true });
    } catch (error) {
      if (error instanceof ReviewNotOpen) return res.status(409).json({ error: "This review is already settled" });
      if (error instanceof RefundAlreadyRecorded) return res.status(409).json({ error: "This refund already settled another payment" });
      console.error("[purchase-recovery] resolve failed", error);
      res.status(500).json({ error: "Could not settle the review" });
    }
  });
}
