/** Living Architecture on the planet: off unless the build says otherwise. Without it none of its code is even downloaded. */
export const LIVING = import.meta.env.VITE_LIVING_ARCHITECTURE_ENABLED === "true";
