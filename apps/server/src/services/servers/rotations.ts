// What each listed server plays (titantf/titan#763, #425): the map pool staff
// gave it in the admin panel (#690), its own or its template's. A pool shows
// once the server has read it, and not while it is empty (the server then
// keeps its own file), so the site never shows a rotation the server does
// not play.
import { heldMap } from "@hype/contracts/held-maps";
import {
	bareMap,
	groupEntries,
	type ServerRotation,
} from "@hype/contracts/server-rotation";
import { type PoolCategory, playedMaps } from "@hype/contracts/staff-map-pools";
import {
	GameServerModel,
	MapPoolModel,
	MapPoolServerModel,
	type mongoose,
} from "@hype/db";

import { BRIEF_STALE_MS, cached } from "../stats/cache";
import { workshopMapName } from "./map-pools/workshop-names";
import { LISTED_SERVERS } from "./servers-live";

type Id = mongoose.Types.ObjectId;

/** Cache key: cleared when a server starts playing another pool (game-read.ts). */
export const ROTATIONS_CACHE = "servers:rotations";
/** Servers read their pool every 5 minutes; a save shows within half a minute. */
const ROTATIONS_TTL_MS = 30_000;
const MVM_TAG = "mvm";

interface PoolRow {
	_id: Id;
	categories?: PoolCategory[];
	maps: { group?: string | null; map: string; off?: boolean }[];
	name: string;
}

async function readRotations(): Promise<Map<string, ServerRotation>> {
	const [servers, links] = await Promise.all([
		// Ids only, apart from the server list's own read of the servers.
		GameServerModel.distinct("_id", LISTED_SERVERS),
		MapPoolServerModel.find({ readPoolId: { $ne: null } })
			.select("readPoolId serverId")
			.lean(),
	]);
	const listed = new Set(servers.map(String));
	// A server plays the pool it last read (its own or its template's) until
	// it reads another one at its next map change.
	const playing = links.filter((link) => listed.has(String(link.serverId)));
	const pools = await MapPoolModel.find({
		_id: { $in: playing.map((link) => link.readPoolId) },
	})
		.select("categories maps.group maps.map maps.off name")
		.lean<PoolRow[]>();
	const poolById = new Map(pools.map((pool) => [String(pool._id), pool]));
	const out = new Map<string, ServerRotation>();
	for (const link of playing) {
		const pool = poolById.get(String(link.readPoolId));
		// Maps on hold stay in the pool, but no server gets them (game-read.ts).
		const maps = pool ? playedMaps(pool).filter((m) => !heldMap(m.map)) : [];
		if (pool && maps.length > 0) {
			const serverId = String(link.serverId);
			out.set(serverId, {
				groups: groupEntries(
					maps.map((m) => ({
						group: m.group ?? "",
						map: workshopMapName(m.map),
					}))
				),
				name: pool.name,
				serverId,
			});
		}
	}
	return out;
}

/**
 * Rotation of every listed server that plays a pool, by server id. The last
 * ones are answered while they are read again (#4614).
 */
export const loadRotations = (): Promise<Map<string, ServerRotation>> =>
	cached(ROTATIONS_CACHE, ROTATIONS_TTL_MS, readRotations, BRIEF_STALE_MS);

/**
 * Every map the MvM servers play, by its own name in lower case. Null when that
 * is not known: there is no such server, or one of them has read no pool yet
 * and plays its own file, which the site cannot read.
 */
export async function mvmServerMaps(): Promise<Set<string> | null> {
	const [servers, rotations] = await Promise.all([
		GameServerModel.distinct("_id", { ...LISTED_SERVERS, tags: MVM_TAG }),
		loadRotations(),
	]);
	const maps = new Set<string>();
	for (const id of servers) {
		const rotation = rotations.get(String(id));
		if (!rotation) {
			return null;
		}
		for (const map of rotation.groups.flatMap((group) => group.maps)) {
			maps.add(bareMap(map).toLowerCase());
		}
	}
	return maps.size > 0 ? maps : null;
}
