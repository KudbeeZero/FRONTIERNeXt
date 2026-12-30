/**
 * Officer careers are an experiment for a local game only (owner, 2026-12-29).
 *   OFFICER_EVOLUTION=true   the career screens and actions exist
 *   OFFICER_EFFECTS=false    careers can be played, but change no production and no battle (to compare the two)
 * Without the first, or outside APP_ENV=local, every rule and number is the one of the regular game.
 */
type Env = Record<string, string | undefined>;
export const officersOn = (env: Env = process.env): boolean => env.OFFICER_EVOLUTION === "true" && env.APP_ENV === "local";
export const officerEffectsOn = (env: Env = process.env): boolean => officersOn(env) && env.OFFICER_EFFECTS !== "false";
