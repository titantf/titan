// One-time data step (titantf/titan#1488): the first mission pool for all
// servers, with every installed mission on. That is what servers play without
// a pool, so nothing changes until staff edit it in the admin panel.
//
// The missions that map pools (titantf/titan#690) have switched off are not
// carried over: no server ever read them, so those missions play today.
//
// To undo: take the pool off "All servers" and delete it. The marker in
// `data_migrations` has its id and keeps this step from making it again.
import { mongoose } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction } from "../../admin/logs";
import { allMissionPools } from "./lookup";
import { keepMissionPoolVersion } from "./shared";
import { insertPool, startPool } from "./start";

export const MISSION_POOL_IMPORT_ID = "mission-pools-import-1488";

export interface MissionPoolImport {
	/** Missions in the new pool. */
	missions: number;
	/** Null when there was a pool for all servers already. */
	poolId: string | null;
}

interface Marker extends MissionPoolImport {
	_id: string;
	at: Date;
}

const markers = () => mongoose.connection.collection<Marker>("data_migrations");

async function runOnce(
	now: Date,
	session: mongoose.ClientSession
): Promise<MissionPoolImport | null> {
	const ran = await markers().findOne(
		{ _id: MISSION_POOL_IMPORT_ID },
		{ session }
	);
	if (ran) {
		return null;
	}
	const pools = await allMissionPools(session);
	const result: MissionPoolImport = { missions: 0, poolId: null };
	if (!pools.some((pool) => pool.forAll)) {
		const pool = startPool(pools, now);
		result.missions = pool.entries.length;
		result.poolId = String(pool._id);
		await insertPool(pool, session);
		await keepMissionPoolVersion(
			pool,
			`started with all ${pool.entries.length} installed missions`,
			session
		);
		await logStaffAction(
			{ id: null, name: "Titan", steamId: null },
			`created mission pool ${pool.name} (${result.poolId}) for every server with all ${pool.entries.length} installed missions`,
			{ session }
		);
	}
	await markers().insertOne(
		{ _id: MISSION_POOL_IMPORT_ID, at: now, ...result },
		{ session }
	);
	return result;
}

/** Runs the step once; null when the marker says it already ran. */
export async function importMissionPoolOnce(
	now = new Date()
): Promise<MissionPoolImport | null> {
	try {
		return await withTransaction((session) => runOnce(now, session));
	} catch (error) {
		// Another replica wrote the marker or the pool first.
		if (isDuplicateKeyError(error)) {
			return null;
		}
		throw error;
	}
}
