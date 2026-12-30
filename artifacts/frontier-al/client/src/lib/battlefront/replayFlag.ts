/** Watching a finished battle again, step by step: off unless the build says otherwise. The server has a switch of its own (BATTLE_REPLAY_ENABLED). */
export const BATTLE_REPLAY = import.meta.env.VITE_BATTLE_REPLAY_ENABLED === "true";
