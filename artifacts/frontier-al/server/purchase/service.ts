/**
 * Atomic land purchase: hold the plot, mint its NFT into admin custody, hand the
 * buyer the two transactions to sign, submit the group, then record ownership
 * from what the chain says.
 *
 * TestNet and LocalNet only. It is switched off on MainNet in code.
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import algosdk from "algosdk";
import { db } from "../db";
import {
  mintIdempotency,
  parcels as parcelsTable,
  players as playersTable,
  plotNfts,
  plotReservations,
} from "../db-schema";
import { getAdminAccount, getAlgodClient, getNetwork } from "../services/chain/client";
import { mintLandNft } from "../services/chain/land";
import { newIntentId } from "../services/chain/chainEventLog";
import { recordPurchaseTransition } from "../services/chain/chainEventStore";
import { buildPurchaseGroup, buyerNeeds, checkSignedByBuyer } from "./atomicGroup";

export class PurchaseError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
  }
}

export function atomicPurchaseEnabled(env: Record<string, string | undefined> = process.env): boolean {
  if (getNetwork() === "mainnet") return false;
  return getNetwork() === "localnet" || env.ATOMIC_PURCHASE === "true";
}

type Reservation = typeof plotReservations.$inferSelect;

async function currentRound(): Promise<number> {
  const status: any = await getAlgodClient().status().do();
  return Number(status.lastRound ?? status["last-round"]);
}

/** Does `address` hold the NFT right now, according to the chain? */
export async function holdsAsset(address: string, assetId: number): Promise<boolean> {
  try {
    const info: any = await getAlgodClient().accountAssetInformation(address, assetId).do();
    const holding = info.assetHolding ?? info["asset-holding"];
    return Number(holding?.amount ?? 0) > 0;
  } catch (error) {
    // algod answers 404 when the account has not opted in.
    if ((error as { status?: number; response?: { status?: number } }).status === 404) return false;
    if ((error as { response?: { status?: number } }).response?.status === 404) return false;
    throw error;
  }
}

/** The chain shows the buyer has the NFT: record that in the game. */
async function commit(r: Reservation): Promise<boolean> {
  const now = Date.now();
  const committed = await db.transaction(async (tx) => {
    const gone = await tx.delete(plotReservations).where(eq(plotReservations.plotId, r.plotId)).returning();
    if (!gone.length) return false;
    const claimed = await tx
      .update(parcelsTable)
      .set({ ownerId: r.playerId, ownerType: "player", purchasePriceAlgo: null, lastAscendClaimTs: now })
      .where(and(eq(parcelsTable.id, r.parcelId), isNull(parcelsTable.ownerId)))
      .returning({ id: parcelsTable.id });
    if (!claimed.length) {
      // Paid on-chain but the plot was taken: keep the record for an operator.
      await tx.insert(plotReservations).values(r);
      console.error(`[CRITICAL] plot ${r.plotId}: buyer ${r.buyerAddress} holds asset ${r.assetId} but the plot is owned`);
      return false;
    }
    await tx
      .update(playersTable)
      .set({ territoriesCaptured: sql`${playersTable.territoriesCaptured} + 1` })
      .where(eq(playersTable.id, r.playerId));
    await tx.update(plotNfts).set({ mintedToAddress: r.buyerAddress }).where(eq(plotNfts.plotId, r.plotId));
    return true;
  });
  return committed;
}

async function release(r: Reservation): Promise<void> {
  await db.transaction(async (tx) => {
    const gone = await tx.delete(plotReservations).where(eq(plotReservations.plotId, r.plotId)).returning();
    if (!gone.length) return;
    await tx
      .update(parcelsTable)
      .set({ purchasePriceAlgo: r.priceAlgo })
      .where(and(eq(parcelsTable.id, r.parcelId), isNull(parcelsTable.ownerId)));
  });
}

/**
 * Settle holds from the chain: record the ones that were paid, free the ones
 * whose transactions can no longer be submitted. Safe to run at any time.
 */
export async function reconcilePurchases(): Promise<{ recorded: number; released: number }> {
  const rows = await db.select().from(plotReservations);
  if (!rows.length) return { recorded: 0, released: 0 };
  const round = await currentRound();
  let recorded = 0;
  let released = 0;
  for (const r of rows) {
    if (await holdsAsset(r.buyerAddress, r.assetId)) {
      if (await commit(r)) recorded++;
    } else if (round > r.lastValid) {
      await release(r);
      released++;
    }
  }
  return { recorded, released };
}

/** The plot's NFT in admin custody, minting it once if it does not exist. */
async function ensureNft(plotId: number, buyer: string): Promise<number> {
  const admin = getAdminAccount().addr.toString();
  const [existing] = await db.select().from(plotNfts).where(eq(plotNfts.plotId, plotId));
  if (existing?.assetId) {
    if (!(await holdsAsset(admin, existing.assetId))) {
      throw new PurchaseError("This plot's NFT is not in the game's custody, so it cannot be sold");
    }
    return existing.assetId;
  }

  const key = `mint:atomic:${plotId}`;
  const now = Date.now();
  const first = await db
    .insert(mintIdempotency)
    .values({ key, status: "pending", assetId: null, txId: null, createdAt: now, updatedAt: now })
    .onConflictDoNothing()
    .returning({ key: mintIdempotency.key });
  if (!first.length) {
    const retry = await db
      .update(mintIdempotency)
      .set({ status: "pending", updatedAt: now })
      .where(and(eq(mintIdempotency.key, key), eq(mintIdempotency.status, "failed")))
      .returning({ key: mintIdempotency.key });
    if (!retry.length) throw new PurchaseError("This plot's NFT is already being minted; try again shortly");
  }

  try {
    const base = (process.env.PUBLIC_BASE_URL ?? "").replace(/\/+$/, "");
    const minted = await mintLandNft({ plotId, receiverAddress: buyer, metadataBaseUrl: base });
    await db
      .insert(plotNfts)
      .values({ plotId, assetId: minted.assetId, mintedToAddress: admin, mintedAt: Date.now() })
      .onConflictDoUpdate({ target: plotNfts.plotId, set: { assetId: minted.assetId, mintedToAddress: admin, mintedAt: Date.now() } });
    await db
      .update(mintIdempotency)
      .set({ status: "confirmed", assetId: minted.assetId, txId: minted.createTxId, updatedAt: Date.now() })
      .where(eq(mintIdempotency.key, key));
    return minted.assetId;
  } catch (error) {
    await db.update(mintIdempotency).set({ status: "failed", updatedAt: Date.now() }).where(eq(mintIdempotency.key, key));
    throw error;
  }
}

export async function preparePurchase(playerId: string, parcelId: string) {
  await reconcilePurchases();
  const [player] = await db.select().from(playersTable).where(eq(playersTable.id, playerId));
  if (!player) throw new PurchaseError("Player not found", 404);
  const buyer = player.address;
  if (!algosdk.isValidAddress(buyer)) throw new PurchaseError("Connect an Algorand wallet to buy land", 403);

  const [parcel] = await db.select().from(parcelsTable).where(eq(parcelsTable.id, parcelId));
  if (!parcel) throw new PurchaseError("Plot not found", 404);

  // The same buyer may start over; their earlier group can still only succeed once.
  const [held] = await db.select().from(plotReservations).where(eq(plotReservations.plotId, parcel.plotId));
  if (held && held.playerId !== playerId) throw new PurchaseError("Another player is buying this plot right now");
  const priceAlgo = held?.priceAlgo ?? parcel.purchasePriceAlgo;
  if (parcel.ownerId) throw new PurchaseError("This plot is already owned");
  if (priceAlgo === null) throw new PurchaseError("This plot is not for sale");
  if (parcel.activeBattleId) throw new PurchaseError("This plot is under attack and cannot be bought");

  const algod = getAlgodClient();
  const account: any = await algod.accountInformation(buyer).do();
  const spendable = Number(account.amount) - Number(account.minBalance ?? account["min-balance"] ?? 0);
  const priceMicro = Math.round(priceAlgo * 1_000_000);
  if (spendable < buyerNeeds(priceMicro)) {
    throw new PurchaseError(
      `Not enough ALGO: this needs ${(buyerNeeds(priceMicro) / 1e6).toFixed(3)} spendable, you have ${(Math.max(0, spendable) / 1e6).toFixed(3)}`,
      402,
    );
  }

  const assetId = await ensureNft(parcel.plotId, buyer);
  const group = buildPurchaseGroup({
    suggestedParams: await algod.getTransactionParams().do(),
    admin: getAdminAccount(),
    buyer,
    assetId,
    priceMicroAlgos: priceMicro,
    plotId: parcel.plotId,
  });

  await db.transaction(async (tx) => {
    if (!held) {
      // Taking the price off the plot stops every other sale path while it is held.
      const taken = await tx
        .update(parcelsTable)
        .set({ purchasePriceAlgo: null })
        .where(and(
          eq(parcelsTable.id, parcelId),
          isNull(parcelsTable.ownerId),
          isNull(parcelsTable.activeBattleId),
          sql`${parcelsTable.purchasePriceAlgo} IS NOT NULL`,
        ))
        .returning({ id: parcelsTable.id });
      if (!taken.length) throw new PurchaseError("This plot was just taken");
    }
    const row = {
      parcelId, playerId, buyerAddress: buyer, assetId, priceAlgo,
      txIds: group.buyerTxIds, adminSigned: group.adminSigned, lastValid: group.lastValid, createdAt: Date.now(),
    };
    await tx
      .insert(plotReservations)
      .values({ plotId: parcel.plotId, ...row })
      .onConflictDoUpdate({ target: plotReservations.plotId, set: row });
  });

  return {
    txns: group.buyerTxns,
    assetId,
    plotId: parcel.plotId,
    priceMicroAlgos: priceMicro,
    lastValid: group.lastValid,
  };
}

export async function submitPurchase(playerId: string, parcelId: string, signed: string[]) {
  const [r] = await db
    .select()
    .from(plotReservations)
    .where(and(eq(plotReservations.parcelId, parcelId), eq(plotReservations.playerId, playerId)));
  if (!r) {
    const [parcel] = await db.select().from(parcelsTable).where(eq(parcelsTable.id, parcelId));
    const [nft] = parcel ? await db.select().from(plotNfts).where(eq(plotNfts.plotId, parcel.plotId)) : [];
    // A repeated submit after success is not an error.
    if (parcel?.ownerId === playerId && nft?.assetId) {
      return { plotId: parcel.plotId, assetId: nft.assetId, txId: null, alreadyOwned: true };
    }
    throw new PurchaseError("This purchase expired; start it again");
  }

  let buyerSigned: Uint8Array[];
  try {
    buyerSigned = checkSignedByBuyer(signed, r.txIds);
  } catch (error) {
    throw new PurchaseError((error as Error).message, 400);
  }

  const algod = getAlgodClient();
  const intent = { intentId: newIntentId(), playerId, kind: "plot" as const, refId: parcelId, txId: r.txIds[0], amount: Math.round(r.priceAlgo * 1e6) };
  try {
    await algod.sendRawTransaction([...buyerSigned, new Uint8Array(Buffer.from(r.adminSigned, "base64"))]).do();
    await algosdk.waitForConfirmation(algod, r.txIds[0], 8);
  } catch (error) {
    // The group is all-or-nothing, but it may already be on-chain (a resubmit).
    if (!(await holdsAsset(r.buyerAddress, r.assetId))) {
      void recordPurchaseTransition({ ...intent, state: "failed", event: "atomic_group_rejected", lastError: (error as Error).message });
      throw new PurchaseError(`The network rejected the purchase: ${(error as Error).message.slice(0, 200)}`, 402);
    }
  }

  if (!(await commit(r))) {
    const [parcel] = await db.select().from(parcelsTable).where(eq(parcelsTable.id, parcelId));
    if (parcel?.ownerId !== playerId) {
      throw new PurchaseError("Payment confirmed but the plot could not be recorded; it has been flagged for review", 500);
    }
  }
  void recordPurchaseTransition({ ...intent, state: "complete", event: "atomic_purchase_complete", metadata: { plotId: r.plotId, assetId: r.assetId } });
  return { plotId: r.plotId, assetId: r.assetId, txId: r.txIds[0], alreadyOwned: false };
}
