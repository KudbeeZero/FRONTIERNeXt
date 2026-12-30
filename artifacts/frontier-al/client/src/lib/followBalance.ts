/** Reads a balance, asking again until it can be read. Null means unknown, never zero. */
export function followBalance(get: () => Promise<number | null>, set: (balance: number | null) => void, everyMs = 5_000): () => void {
  let stopped = false, timer: ReturnType<typeof setTimeout> | undefined;
  const ask = () => void get().then((b) => {
    if (stopped) return;
    set(b);
    if (b === null) timer = setTimeout(ask, everyMs);
  });
  ask();
  return () => { stopped = true; clearTimeout(timer); };
}
