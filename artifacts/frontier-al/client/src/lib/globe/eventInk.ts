/** The quieter words of a globe event card: the event's colour, lightened until it can be read on the card. */
export function eventInk(hex: string): string {
  const mix = [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.55 + 255 * 0.45));
  return `#${mix.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}
