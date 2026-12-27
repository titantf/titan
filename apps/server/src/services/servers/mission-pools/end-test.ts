// The end of a staff test of a mission (titantf/titan#1490): when staff decline
// it or ask for changes, or its maker takes it back, the test server stops
// playing it. The entry stays in the pool, switched off, so staff can see it.
import {
	type MissionTarget,
	missionKey,
} from "@hype/contracts/staff-mission-pools";
import { MissionPoolModel, type mongoose, ServerMissionModel } from "@hype/db";

import type { LogSave } from "../templates/shared";
import { allMissionPools, poolOfTarget } from "./lookup";
import { keepMissionPoolVersion } from "./shared";

export interface EndedTest {
	/** Writes the staff log line; without it only the pool's version list has it. */
	log?: LogSave;
	/** The servers staff tested it on. */
	serverIds: readonly string[];
	submissionId: string;
	/** Why, for the version list: "declined". */
	why: string;
}

/**
 * Switches a mission nobody approved off in the pools of its test servers. The
 * caller checks that no version of it was ever approved.
 */
export async function endMissionTest(
	{ log, serverIds, submissionId, why }: EndedTest,
	session: mongoose.ClientSession
): Promise<void> {
	if (serverIds.length === 0) {
		return;
	}
	const missions = await ServerMissionModel.find({
		source: "maker",
		submissionId,
	})
		.select("name")
		.session(session)
		.lean<{ name: string }[]>();
	const keys = new Set(missions.map(({ name }) => missionKey(name)));
	const pools = await allMissionPools(session);
	const tested = new Set(
		serverIds.map((serverId) => {
			const target: MissionTarget = { scope: "server", serverId };
			return poolOfTarget(pools, target);
		})
	);
	for (const pool of tested) {
		const on = (pool?.entries ?? []).filter(
			(entry) => entry.on && keys.has(missionKey(entry.mission))
		);
		if (!pool || on.length === 0) {
			continue;
		}
		const next = {
			...pool,
			entries: pool.entries.map((entry) =>
				on.includes(entry) ? { ...entry, on: false } : entry
			),
			revision: pool.revision + 1,
		};
		const names = on.map((entry) => entry.mission).join(", ");
		const change = `switched off ${names}: ${why} after a test`;
		// biome-ignore lint/performance/noAwaitInLoops: one session, one operation at a time
		await MissionPoolModel.updateOne(
			{ _id: pool._id },
			{ $set: { entries: next.entries, revision: next.revision } },
			{ session }
		);
		await keepMissionPoolVersion(next, change, session);
		await log?.(
			`edited mission pool ${pool.name} (${pool._id}), r${next.revision} at the next map change: ${change}`,
			session
		);
	}
}
