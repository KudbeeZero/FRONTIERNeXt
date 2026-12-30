# Subplot listing integrity (SEC-2)

LOCAL BRANCH ONLY. Do not push until the owner approves: the repository is public and this describes an open flaw on `main`.

## Fixed
- Listing and buying require a whole-number price from 1 to 100,000 ASCEND (`isSubParcelAskPrice`).
- The three listing routes tie the seller or buyer to the session (`authorize`). The shared mutation check reads only the first identity field in a body, so it did not cover them.
- A cancelled or sold listing no longer blocks a new one; concurrent creates open one listing.
- Cancel is conditional on the listing still being open. Purchase claims the subplot only if the seller still holds it.
- The open-listings read returns only listings that can be bought. No stored row is rewritten.

## Evidence
`server/storage/subParcelListing.db.spec.ts`: 28 of 36 failed before the fix, 36 pass after. Routes were first moved, unchanged, into `server/subParcelListingRoutes.ts`.

## Open
- The shared mutation check should test every identity field (auth change; needs approval).
- Fixed later: every change of owner (sale, strike, unowned purchase) cancels the open listings in the same transaction. The made-after-acquisition check stays for rows written before this.
- No database constraint on the price (would need a migration).
- Production data not inspected. Read-only query: `SELECT id, status, ask_price_frontier, seller_id, buyer_id, created_at, sold_at FROM sub_parcel_listings WHERE NOT (ask_price_frontier BETWEEN 1 AND 100000 AND ask_price_frontier::numeric % 1 = 0);`
- Before a deploy: a client that sends the price as a string is now refused (the game client sends a number).
