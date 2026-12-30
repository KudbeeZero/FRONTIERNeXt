/** Where large files live, from the server's settings. Everything is off by default; then the game serves its own files as it always did. */
import { FolderStore, ObjectStoreError, S3Store, type ObjectStore } from "./store";

export type Shelf = "public" | "private";
type Env = Record<string, string | undefined>;

/** `public`: game files anybody may see. `private`: replays and archives; readable only through the server or a short-lived link. */
export function objectStore(shelf: Shelf, env: Env = process.env): ObjectStore | null {
  const kind = env.OBJECT_STORE ?? "off";
  if (kind === "off") return null;
  if (kind === "folder") {
    if (!env.OBJECT_STORE_DIR) throw new ObjectStoreError("OBJECT_STORE_DIR is missing");
    return new FolderStore(`${env.OBJECT_STORE_DIR}/${shelf}`);
  }
  if (kind !== "s3") throw new ObjectStoreError("OBJECT_STORE must be off, folder or s3");
  const need = (name: string) => { const v = env[name]; if (!v) throw new ObjectStoreError(`${name} is missing`); return v; };
  const buckets = { public: need("OBJECT_STORE_PUBLIC_BUCKET"), private: need("OBJECT_STORE_PRIVATE_BUCKET") };
  if (buckets.public === buckets.private) throw new ObjectStoreError("public and private files need separate buckets");
  return new S3Store({
    endpoint: need("OBJECT_STORE_ENDPOINT"), region: env.OBJECT_STORE_REGION ?? "auto", bucket: buckets[shelf],
    credentials: { keyId: need("OBJECT_STORE_KEY_ID"), secret: need("OBJECT_STORE_SECRET") },
  });
}
