// The game side of map pools: what a server reads about its own rotation.
// The pool of the server's template wins over the server's own (#690).
import { heldMap } from "@hype/contracts/held-maps";
import { POOL_READ_MINUTES } from "@hype/contracts/staff-map-pools";
import { MapPoolModel, MapPoolServerModel, type mongoose } from "@hype/db";
import type { MapPoolResponse } from "@hype/game-contract";

import { clearCache } from "../../stats/cache";
import type { PoolDoc } from "../map-pools";
import { ROTATIONS_CACHE } from "../rotations";
import { templateOfServer, templateRef } from "../templates/lookup";
import { poolOf } from "../templates/resolve";
import { missionsNow } from "./renames";

type Id = mongoose.Types.ObjectId;

/** A little under the read interval, so every read of an idle server counts. */
const READ_WRITE_MS = POOL_READ_MINUTES * 60_000 - 30_000;

/** GET /api/game/v1/maps/pool: the rotation of one server; null = its own file. */
export async function poolForServer(
	serverId: Id,
	now = new Date()
): Promise<MapPoolResponse> {
	const [link, template] = await Promise.all([
		MapPoolServerModel.findOne({ serverId }).lean(),
		templateOfServer(serverId),
	]);
	const poolId = poolOf(link?.poolId, template);
	const doc = poolId
		? await MapPoolModel.findById(poolId).lean<PoolDoc>()
		: null;
	// A server that only ever played its template's pool gets its row here.
	if (link || doc) {
		await noteRead(serverId, link, doc, now);
	}
	// A map on hold stays in the pool, but no server gets it.
	const maps = doc?.maps.filter((entry) => !heldMap(entry.map)) ?? [];
	return {
		pool: doc
			? {
					entries: maps.map((entry) => ({
						group: entry.group || null,
						map: entry.map,
						// A mission saved under its old name (#1151) is sent as it is now.
						offMissions: missionsNow(entry.offMissions),
					})),
					id: String(doc._id),
					maps: cycleMaps(maps),
					name: doc.name,
					offMissions: maps.flatMap((entry) => entry.offMissions),
					revision: doc.revision,
				}
			: null,
		template: template ? templateRef(template) : null,
	};
}

/**
 * The map cycle file of a pool, each map once in play order. A UMC pool with
 * vote groups and also maps without a group (Multi-Mod: the vote lists plus
 * the server's short mapcycle.txt) keeps those two apart: the cycle is only
 * the maps without a group. Otherwise every map of the pool.
 */
export function cycleMaps(
	entries: readonly { group?: string | null; map: string }[]
): string[] {
	const plain = entries.filter((entry) => !entry.group);
	const cycle =
		plain.length > 0 && plain.length < entries.length ? plain : entries;
	return [...new Set(cycle.map((entry) => entry.map))];
}

/** "Picked up" in the admin panel; one write per READ_WRITE_MS when nothing changed. */
async function noteRead(
	serverId: Id,
	link: {
		readAt?: Date | null;
		readPoolId?: Id | null;
		readRevision?: number | null;
	} | null,
	doc: PoolDoc | null,
	now: Date
) {
	const same =
		String(link?.readPoolId ?? null) === String(doc?._id ?? null) &&
		(link?.readRevision ?? null) === (doc?.revision ?? null);
	const age = now.getTime() - (link?.readAt?.getTime() ?? 0);
	if (same && age < READ_WRITE_MS) {
		return;
	}
	await MapPoolServerModel.updateOne(
		{ serverId },
		{
			$set: {
				readAt: now,
				readPoolId: doc?._id ?? null,
				readRevision: doc?.revision ?? null,
			},
		},
		{ upsert: true }
	);
	// The server now plays another pool: the site shows it at once.
	if (String(link?.readPoolId ?? null) !== String(doc?._id ?? null)) {
		clearCache(ROTATIONS_CACHE);
	}
}
