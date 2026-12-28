// The end of a staff test of a mission (titantf/titan#1490): when staff decline
// it, ask for changes or remove it, or its maker takes it back, the test server
// stops playing it. The entry stays in the pool, switched off, so staff can see
// it. A version that staff approved plays on.
import {
	type MissionTarget,
	missionKey,
} from "@hype/contracts/staff-mission-pools";
import {
	MissionPoolModel,
	type mongoose,
	ServerMissionModel,
	type StoredWorkshopMission,
	WorkshopSubmissionModel,
} from "@hype/db";

import type { LogSave } from "../templates/shared";
import { allMissionPools, poolOfTarget } from "./lookup";
import { keepMissionPoolVersion } from "./shared";

export interface EndedTest {
	/** Writes the staff log line; without it only the pool's version list has it. */
	log?: LogSave;
	submissionId: string;
	/** Why, for the version list: "declined". */
	why: string;
}

type Tested = Pick<
	StoredWorkshopMission,
	"approvedName" | "approvedVersion" | "tests" | "version"
>;

/** Whether nothing of it can be told apart from what staff approved. */
const allApproved = ({ approvedName, approvedVersion, version }: Tested) =>
	Boolean(approvedVersion) && (approvedVersion === version || !approvedName);

/**
 * Switches a mission nobody approved off in the pools of its test servers. Call
 * it after the change of the submission, in the same transaction, so a test
 * saved at the same moment is seen. Does nothing for one that had no test.
 */
export async function endMissionTest(
	{ log, submissionId, why }: EndedTest,
	session: mongoose.ClientSession
): Promise<void> {
	const doc = await WorkshopSubmissionModel.findById(submissionId)
		.select(
			"mission.approvedName mission.approvedVersion mission.tests mission.version"
		)
		.session(session)
		.lean<{ mission?: Tested }>();
	const tested = doc?.mission;
	const serverIds = new Set(
		(tested?.tests ?? []).map(({ serverId }) => String(serverId))
	);
	if (!tested || serverIds.size === 0 || allApproved(tested)) {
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
	if (tested.approvedName) {
		keys.delete(missionKey(tested.approvedName));
	}
	const pools = await allMissionPools(session);
	const testPools = new Set(
		[...serverIds].map((serverId) => {
			const target: MissionTarget = { scope: "server", serverId };
			return poolOfTarget(pools, target);
		})
	);
	for (const pool of testPools) {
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
