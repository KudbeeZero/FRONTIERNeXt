import { resolveApiUrl } from "@/lib/queryClient";

/**
 * Loads `/api/economics`. Rejects on a non-2xx response (the server answers 503
 * until the chain is configured) so the error body is never treated as data.
 */
export async function fetchEconomics<T = any>(): Promise<T> {
  const res = await fetch(resolveApiUrl("/api/economics"));
  if (!res.ok) throw new Error(`/api/economics failed: ${res.status}`);
  return res.json();
}
