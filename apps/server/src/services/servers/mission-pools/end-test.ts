// The end of a staff test of a mission (titantf/titan#1490): when staff decline
// it, ask for changes or remove it, or its maker takes it back, the test server
// stops playing it. The entry stays in the pool, switched off, so staff can see
// it. When staff accept it, the entry goes: it plays where they picked. A version
// that staff approved plays on, until staff take the mission down (#6580): then
// it is switched off in every pool.
import {
	type MissionPoolEntry,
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
import { allMissionPools, type MissionPoolDoc, poolOfTarget } from "./lookup";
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

interface Test {
	/** The names of the versions nobody approved, as pool entries have them. */
	keys: Set<string>;
	pools: MissionPoolDoc[];
	/** The own pools of the servers it was tested on. */
	testPools: Set<MissionPoolDoc>;
}

/** What the tests of a submission left in the pools; null when nothing. */
async function testOf(
	submissionId: string,
	session: mongoose.ClientSession
): Promise<Test | null> {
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
		return null;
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
	const testPools = [...serverIds].flatMap(
		(serverId) => poolOfTarget(pools, { scope: "server", serverId }) ?? []
	);
	return { keys, pools, testPools: new Set(testPools) };
}

/** Saves the new entries of a pool, with its version and a staff log line. */
async function saveEntries(
	pool: MissionPoolDoc,
	{ change, entries }: { change: string; entries: MissionPoolEntry[] },
	log: LogSave | undefined,
	session: mongoose.ClientSession
): Promise<void> {
	const next = { ...pool, entries, revision: pool.revision + 1 };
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

const namesOf = (entries: readonly MissionPoolEntry[]) =>
	entries.map((entry) => entry.mission).join(", ");

/** Switches the missions of these names off in these pools. */
async function switchOff(
	pools: Iterable<MissionPoolDoc>,
	keys: ReadonlySet<string>,
	{ log, why }: Pick<EndedTest, "log" | "why">,
	session: mongoose.ClientSession
): Promise<void> {
	for (const pool of pools) {
		const on = pool.entries.filter(
			(entry) => entry.on && keys.has(missionKey(entry.mission))
		);
		if (on.length === 0) {
			continue;
		}
		const entries = pool.entries.map((entry) =>
			on.includes(entry) ? { ...entry, on: false } : entry
		);
		const change = `switched off ${namesOf(on)}: ${why}`;
		// biome-ignore lint/performance/noAwaitInLoops: one session, one operation at a time
		await saveEntries(pool, { change, entries }, log, session);
	}
}

/**
 * Switches a mission nobody approved off in the pools of its test servers. Call
 * it after the change of the submission, in the same transaction, so a test
 * saved at the same moment is seen. Does nothing for one that had no test.
 */
export async function endMissionTest(
	{ log, submissionId, why }: EndedTest,
	session: mongoose.ClientSession
): Promise<void> {
	const test = await testOf(submissionId, session);
	if (test) {
		const ended = { log, why: `${why} after a test` };
		await switchOff(test.testPools, test.keys, ended, session);
	}
}

/**
 * Staff took the mission down: every version of it is switched off in every
 * pool (#6580). Accepting it again switches it on where they pick. Call it in
 * the transaction of the takedown. Does nothing for what is no mission.
 */
export async function switchMissionOff(
	{ submissionId, ...ended }: EndedTest,
	session: mongoose.ClientSession
): Promise<void> {
	const missions = await ServerMissionModel.find({
		source: "maker",
		submissionId,
	})
		.select("name")
		.session(session)
		.lean<{ name: string }[]>();
	if (missions.length === 0) {
		return;
	}
	const keys = new Set(missions.map(({ name }) => missionKey(name)));
	await switchOff(await allMissionPools(session), keys, ended, session);
}

/**
 * Takes what its tests left, on or off, out of the pools of the test servers:
 * staff accept it now, and it plays where they picked. A server's own pool wins
 * over the pool of all servers, so an entry that stayed would keep it off there,
 * or on where nobody picked it. The pools of `targets` stay as they are, the
 * mission is saved to them next. Call it before the submission is approved, in
 * the same transaction: it keeps the version approved until now.
 */
export async function clearMissionTests(
	{
		log,
		submissionId,
		targets,
	}: Omit<EndedTest, "why"> & { targets: readonly MissionTarget[] },
	session: mongoose.ClientSession
): Promise<void> {
	const test = await testOf(submissionId, session);
	if (!test) {
		return;
	}
	const { keys, pools, testPools } = test;
	const picked = new Set(targets.map((target) => poolOfTarget(pools, target)));
	for (const pool of testPools) {
		const left = pool.entries.filter((entry) =>
			keys.has(missionKey(entry.mission))
		);
		if (picked.has(pool) || left.length === 0) {
			continue;
		}
		const entries = pool.entries.filter((entry) => !left.includes(entry));
		const change = `took out ${namesOf(left)}: staff accepted it after a test`;
		// biome-ignore lint/performance/noAwaitInLoops: one session, one operation at a time
		await saveEntries(pool, { change, entries }, log, session);
	}
}
