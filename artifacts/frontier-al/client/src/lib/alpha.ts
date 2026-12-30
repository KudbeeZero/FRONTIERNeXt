/** Client half of the private alpha (VITE_ALPHA_MODE at build time; the server decides with ALPHA_MODE). */
import { resolveApiUrl } from "./queryClient";
import { clearAuthToken, getAuthToken, setAuthToken } from "./authToken";
import { endDevSession, startDevSession } from "./devSession";

/** Engineering pages and the public website: not part of the private alpha. */
export const closedInAlpha = (path: string): boolean => /^\/+(mission-control|voices|lab|testnet|landing|info)(\/|$)/i.test(path);

export type AlphaAnswer = { ok: true; key?: string } | { ok: false; message: string };
export type AlphaState = "in" | "out" | "unreachable";

const headers = (): Record<string, string> => { const t = getAuthToken(); return { "content-type": "application/json", ...(t ? { authorization: `Bearer ${t}` } : {}) }; };

/** Is this browser signed in? A refusal clears what is stored; a server that cannot be reached clears nothing. */
export async function alphaState(): Promise<AlphaState> {
  try {
    const r = await fetch(resolveApiUrl("/api/alpha/status"), { headers: headers(), credentials: "include", cache: "no-store" });
    if (!r.ok) return "unreachable";
    const body = (await r.json()) as { signedIn: boolean; address: string | null };
    if (body.signedIn && body.address) { startDevSession(body.address); return "in"; }
    clearAuthToken(); endDevSession();
    return "out";
  } catch { return "unreachable"; }
}

async function send(path: string, body: object): Promise<AlphaAnswer> {
  try {
    const r = await fetch(resolveApiUrl(path), { method: "POST", headers: { "content-type": "application/json" }, credentials: "include", body: JSON.stringify(body) });
    const data = (await r.json().catch(() => ({}))) as { token?: string; address?: string; key?: string; error?: string };
    if (!r.ok || !data.token || !data.address) return { ok: false, message: data.error ?? "That did not work. Try again." };
    setAuthToken(data.token); startDevSession(data.address);
    return { ok: true, key: data.key };
  } catch { return { ok: false, message: "The game cannot be reached. Check your connection and try again." }; }
}
export const joinAlpha = (code: string, name: string) => send("/api/alpha/join", { code, name });
export const enterAlpha = (key: string) => send("/api/alpha/enter", { key });
