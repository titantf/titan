// GET /api/servers/disconnects (legacy disconnects.php): the latest player
// disconnects. `server_disconnects` is an append-only per-session log, so the
// read walks the {createdAt: -1, _id: -1} index and is shared per TTL.
import { ServerDisconnectModel } from "@hype/db";

import { shownName } from "../core/user-cards";
import { cached } from "../stats/cache";

/** The game servers ended the session themselves: nobody left. */
const UPDATED = "reload";

/** Our own reasons (docs/game/ARCHITECTURE.md) in words. */
const REASONS: Record<string, string> = {
	"mapchange-timeout": "Left at a map change",
	[UPDATED]: "Server update",
};

/** Why a session ended, as a player reads it. */
export const reasonWords = (reason: string): string =>
	REASONS[reason] ?? reason;

export const RECENT_DISCONNECTS_LIMIT = 50;
export const RECENT_DISCONNECTS_TTL_MS = 15_000;

export interface RecentDisconnect {
	createdAt: Date;
	hostname: string;
	id: number | string;
	map: string;
	name: string;
	reason: string;
}

export async function queryRecentDisconnects(): Promise<RecentDisconnect[]> {
	const rows = await ServerDisconnectModel.find({
		reason: { $ne: UPDATED },
	})
		.sort({ createdAt: -1, _id: -1 })
		.limit(RECENT_DISCONNECTS_LIMIT)
		.select("legacyId createdAt hostname map name reason")
		.lean();
	return rows.map((r) => ({
		createdAt: r.createdAt,
		hostname: r.hostname,
		id: r.legacyId ?? String(r._id).slice(-6),
		map: r.map,
		name: shownName(r.name),
		reason: reasonWords(r.reason),
	}));
}

export const recentDisconnects = (): Promise<RecentDisconnect[]> =>
	cached(
		"servers:disconnects",
		RECENT_DISCONNECTS_TTL_MS,
		queryRecentDisconnects
	);
