# Large files outside the server (built, switched off)

`server/objectStore/` can serve pictures, music and private replays from any S3-compatible storage. Nothing happens unless `ASSET_ORIGIN` is set.
No bucket exists.

- **Names come from content**, so an old page never receives a wrong new file.
- **Missing, wrong or unreachable:** the server's own copy is used. The files stay in the game until the owner decides otherwise.
- **Private files** need a signed link that expires; without one the answer is 403. Keys stay on the server.
- `script/assets.ts` lists, copies (dry run unless told) and checks.

**Never in object storage:** ownership, balances, battles, officers, anything that changes and must agree with something else. That is PostgreSQL.

**Tested:** 23 tests against a local stand-in. **Not tested:** a real provider, partial downloads against one.

**Recommendation (2026-12-29):** Tigris when the catalog passes about 1 GB or 500 players; until then the files cost almost nothing where they are.
Cloudflare R2 is somewhat cheaper at every size and is the better place for backups, because it is a different account from the server's.

**The owner approves first:** provider, spending limit, one public and one private bucket, copying 66 MB, the switch. **Way back:** remove `ASSET_ORIGIN`.
