# Object storage for large files

**Status: built and tested locally. Not switched on anywhere; no bucket exists.** Everything is off by default, and then the game serves its own files exactly as before.

What may live there: pictures, sound, models, finished replays and archives. What must not: anything the game changes while it runs. PostgreSQL stays the only authority for players, land, balances and battles.

## Parts

| File | Job |
|---|---|
| `server/objectStore/store.ts` | One interface, two places: a folder, or any S3-compatible service (Tigris, R2, B2, S3). Time limit (body included), three tries, content check |
| `server/objectStore/config.ts` | Reads the settings. Public and private files must have separate buckets |
| `server/objectStore/manifest.ts` | The list of files: fingerprint, stored name, type, size. The same content is stored once |
| `server/objectStore/delivery.ts` | Sends browsers to storage for listed files; falls back to the server's own copy |
| `script/assets.ts` | `list`, `plan` (dry run), `copy --yes`, `verify` |
| `script/objectStoreWitness.ts` | Rehearses the whole move on this computer, with the AWS command line as an independent witness |

## Settings (server only; never `VITE_`)

| Name | Meaning |
|---|---|
| `OBJECT_STORE` | `off` (default), `folder` or `s3` |
| `OBJECT_STORE_DIR` | the folder, for `folder` |
| `OBJECT_STORE_ENDPOINT`, `_REGION`, `_PUBLIC_BUCKET`, `_PRIVATE_BUCKET` | for `s3`; region defaults to `auto` |
| `OBJECT_STORE_KEY_ID`, `OBJECT_STORE_SECRET` | secrets of the hosting platform; needed by the server only for private replays, and by the person who copies files |
| `ASSET_ORIGIN` | public address of the public bucket. Setting it switches browsers over; removing it switches back |
| `ASSET_MANIFEST` | where the list is; default `dist/public/asset-manifest.json` |

## Moving the files

1. `tsx script/assets.ts list --out dist/public/asset-manifest.json` (add `--skip` for recordings whose rights are not confirmed).
2. `plan`: shows what would be copied. Writes nothing.
3. `copy --yes`: copies what is missing and reads every file back. Originals are only read. Running it again copies nothing.
4. `verify` whenever wanted.
5. Set `ASSET_ORIGIN` and restart. The server first fetches one file as a browser would; if the content or the permission header (CORS) is wrong, it keeps serving its own files and looks again every 30 seconds.

**Rollback:** remove `ASSET_ORIGIN` and restart. The originals never left the build. Stored names contain the content's fingerprint, so an older page still finds its older files; never delete a version while a page that uses it may be open.

## The bucket needs

- public bucket: public reading, `Access-Control-Allow-Origin` for the game's address (3D pictures and sound need it), a custom domain with a CDN if offered;
- private bucket: no public reading. The server checks who may see a replay, then reads it itself or gives a link that lasts at most an hour.

## Not covered yet

Range requests are answered by the provider and by the game's own file server, but have not been tried against a real provider. Neither has speed. Files that Vite fingerprints itself (`client/src/assets`, about 7 MB) stay with the build.
