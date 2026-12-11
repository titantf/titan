// GET /api/servers/disconnects (legacy disconnects.php): the latest player
// disconnects. `server_disconnects` is an append-only per-session log, so the
// read walks the {createdAt: -1, _id: -1} index and is shared per TTL.
import { ServerDisconnectModel } from "@hype/db";

import { cached } from "../stats/cache";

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
	const rows = await ServerDisconnectModel.find({})
		.sort({ createdAt: -1, _id: -1 })
		.limit(RECENT_DISCONNECTS_LIMIT)
		.select("legacyId createdAt hostname map name reason")
		.lean();
	return rows.map((r) => ({
		createdAt: r.createdAt,
		hostname: r.hostname,
		id: r.legacyId ?? String(r._id).slice(-6),
		map: r.map,
		name: r.name,
		reason: r.reason,
	}));
}

export const recentDisconnects = (): Promise<RecentDisconnect[]> =>
	cached(
		"servers:disconnects",
		RECENT_DISCONNECTS_TTL_MS,
		queryRecentDisconnects
	);
