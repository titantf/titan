// Whether the server list has anything to show: true once at least one game
// server is registered and listed (the same `enabled` filter GET /api/servers
// lists from). The web reads it as the `servers` switch of
// GET /api/core/flags/switches and hides every link and live block about the
// server list while it is false (the /servers page itself still answers, with
// its "no game server is up" lobby), so the first registered server brings
// them back with no deploy.
import { GameServerModel } from "@hype/db";

import { logEvent } from "../../lib/request-log";
import { cached, clearCache } from "../stats/cache";

/** The servers the public list shows (GET /api/servers, the navbar menu). */
export const LISTED_SERVERS = { enabled: true } as const;

/** How long one answer is reused in this process. */
export const SERVERS_LIVE_TTL_MS = 60_000;

const CACHE_KEY = "servers:live";

/**
 * True when the registry has at least one listed server. Read only, one
 * indexed `exists` per SERVERS_LIVE_TTL_MS per process. A failed read is
 * false and is not cached (the next call reads again), so the section stays
 * hidden rather than opening onto a broken list.
 */
export async function serversLive(): Promise<boolean> {
	try {
		return await cached(
			CACHE_KEY,
			SERVERS_LIVE_TTL_MS,
			async () => (await GameServerModel.exists(LISTED_SERVERS)) !== null
		);
	} catch (error) {
		logEvent("warn", { action: "servers.live_read_failed" }, error);
		return false;
	}
}

/** Forget the cached answer (tests; a registry write that must show at once). */
export const clearServersLive = (): void => clearCache(CACHE_KEY);
