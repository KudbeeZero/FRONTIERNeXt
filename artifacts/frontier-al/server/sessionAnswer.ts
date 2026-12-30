/** What "who am I?" answers. A signed session for a player who no longer exists counts as no session. */
export async function sessionAnswer<P>(
  auth: { address: string; playerId: string } | null,
  getPlayer: (id: string) => Promise<P | undefined | null>,
): Promise<{ status: number; body: Record<string, unknown>; clear?: boolean }> {
  if (!auth) return { status: 401, body: { authenticated: false } };
  try {
    const player = await getPlayer(auth.playerId);
    if (!player) return { status: 401, body: { authenticated: false }, clear: true };
    return { status: 200, body: { authenticated: true, address: auth.address, player } };
  } catch {
    // Not being able to look is not a reason to sign anyone out.
    return { status: 503, body: { error: "The session could not be checked. Try again." } };
  }
}
