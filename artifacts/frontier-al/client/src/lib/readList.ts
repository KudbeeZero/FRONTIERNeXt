import { resolveApiUrl } from "@/lib/queryClient";

/** Reads a list. An error reply is an error, never data: `{ error }` used to reach `.map` and take the panel down. */
export async function readList<T>(url: string): Promise<T[]> {
  const res = await fetch(resolveApiUrl(url));
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  const body: unknown = await res.json();
  if (!Array.isArray(body)) throw new Error(`${url} did not answer with a list`);
  return body as T[];
}
