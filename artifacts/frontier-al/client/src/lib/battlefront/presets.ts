/** Orders worked out by asking the server's forecast. They only set troops and extra stores. */
export interface Order { troops: number; iron: number; fuel: number }
export interface Limits { maxTroops: number; spareIron: number; spareFuel: number }
type Ask = (order: Order) => Promise<{ wins: number; rolls: number }>;

/** The smallest number from lo to hi that passes, given that hi does. */
async function lowest(lo: number, hi: number, passes: (n: number) => Promise<boolean>): Promise<number> {
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (await passes(mid)) hi = mid;
    else lo = mid + 1;
  }
  return hi;
}

/**
 * The fewest troops that reach `wins` of the server's rolls; if all of them fall short, all of them plus the smallest
 * equal share of the spare iron and fuel. Null when what the player holds is not enough.
 */
export async function findForce(ask: Ask, { maxTroops, spareIron, spareFuel }: Limits, wins: number): Promise<Order | null> {
  if (maxTroops < 1) return null;
  const reaches = async (o: Order) => (await ask(o)).wins >= wins;
  if (await reaches({ troops: maxTroops, iron: 0, fuel: 0 })) {
    return { troops: await lowest(1, maxTroops, (troops) => reaches({ troops, iron: 0, fuel: 0 })), iron: 0, fuel: 0 };
  }
  // Extras in twentieths of what is spare: five more questions at most.
  const extra = (n: number): Order => ({ troops: maxTroops, iron: Math.ceil((Math.max(0, spareIron) * n) / 20), fuel: Math.ceil((Math.max(0, spareFuel) * n) / 20) });
  if (!(await reaches(extra(20)))) return null;
  return extra(await lowest(1, 20, (n) => reaches(extra(n))));
}
