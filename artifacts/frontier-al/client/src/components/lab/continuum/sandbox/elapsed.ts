export const elapsed = (ms: number) => {
  const s = Math.floor(ms / 1000), d = Math.floor(s / 86_400), h = Math.floor((s % 86_400) / 3600), m = Math.floor((s % 3600) / 60);
  return `+${[d && `${d}d`, h && `${h}h`, m && `${m}m`, `${s % 60}s`].filter(Boolean).join(" ")}`.replace(/ 0s$/, "");
};
