# Audit — fix/missing-images

## Problem
Faction records pointed at `/faction/images/<name>.svg` and weapon NFT records at
`/images/weapons/<category>.png`. None of the 12 files existed (noted 2026-07-08).

## Change
- Faction: the existing emblem art, copied to `client/public/faction/images/<name>.png`;
  the record now says `.png`. The on-chain address (`/faction/<name>`) is unchanged.
- Weapons: 8 simple 512px icons drawn for this fix. Placeholders: replace the files to
  change the art.
- `server/nftImages.ts` holds both paths; its test fails if a file is missing.

## Checklist
- [x] Test written first and failed, then passed.
- [x] `check` exit 0; client 576 passed; server 749 passed / 26 skipped; coverage gate
      passed (94.64% lines); `build` exit 0.
- [x] Local server: each faction record leads to its picture; all 8 weapon pictures load.
- [x] No screen in the game or info pages had a missing image (browser crawl).
- [x] No funds, ASA creation, auth or transfer code.
- [ ] Not tested on production.

## Still open
`https://frontierprotocol.app/faction/KRONOS` returned the web page (200 `text/html`),
not the record: the Cloudflare Pages Function covers only `/nft/metadata/*`. Which domain
the minted faction ASAs point at was not checked.
