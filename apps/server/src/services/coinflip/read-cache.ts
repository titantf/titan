// Viewer-independent coinflip reads (the lobby, the shared Super Jackpot
// round) are polled every 2–3 s by every open tab. They are computed once per
// LOBBY_TTL_MS per process (with in-flight de-duplication) and dropped by every
// write in this package, so the acting player sees their own change at once.
import { cached, clearCache } from "../stats/cache";

/** Freshness of the shared lobby/jackpot payloads (clients poll every 3 s). */
export const LOBBY_TTL_MS = 1500;

const PREFIX = "coinflip:shared:";

export const sharedRead = <T>(name: string, compute: () => Promise<T>) =>
	cached(`${PREFIX}${name}`, LOBBY_TTL_MS, compute);

/** Call after every coinflip/jackpot write (commit). */
export const invalidateCoinflipReads = () => clearCache(PREFIX);
