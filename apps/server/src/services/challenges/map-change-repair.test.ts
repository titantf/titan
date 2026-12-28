// Points of map tasks that got lost after a map change (titantf/titan#3721):
// each pair of the list goes up once, never over the goal.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	LawModuleModel,
	mongoose,
	UserChallengeModel,
} from "@hype/db";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { player } from "../farm/test-helpers";
import { MAP_CHANGE_PAIRS } from "./map-change-pairs";
import {
	MAP_CHANGE_REPAIR_ID,
	pairKey,
	repairMapChangeOnce,
} from "./map-change-repair";

// The game domains register the counters on import, as in the running server,
// and connect to DATABASE_URL.
process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
await import("../game");

setDefaultTimeout(30_000);
setupTestDb("map-change-repair");

const NOW = new Date("2026-12-28T12:00:00Z");
const PACK = "Payload";
const GOAL = 100;
const HASH = /^[0-9a-f]{16}$/;
const BEFORE = new Date("2026-12-11T12:00:00Z");
/** When the tasks last changed; past Mongoose, which writes the time of now. */
const tasksChangedAt = (updatedAt: Date) =>
	ChallengeModel.collection.updateMany({}, { $set: { updatedAt } });
const records = () =>
	mongoose.connection.collection<{ _id: string }>("data_migrations");

beforeAll(async () => {
	const lawModule = await LawModuleModel.create({ code: "kill" });
	const category = await ChallengeCategoryModel.create({
		description: "Modes",
		name: "Modes",
	});
	const unlockAt = new Date("2018-12-25T00:00:00Z");
	const set = await ChallengeSetModel.create({
		categoryId: category._id,
		description: PACK,
		enabled: true,
		name: PACK,
		unlockAt,
	});
	await ChallengeModel.insertMany(
		["Robots", "Giants"].map((name) => ({
			filter: { target: { kind: "robot" }, v: 1 },
			lawModuleId: lawModule._id,
			name,
			points: GOAL,
			setId: set._id,
			unlockAt,
		}))
	);
});

beforeEach(async () => {
	await Promise.all([
		UserChallengeModel.deleteMany({}),
		records().deleteMany({}),
		tasksChangedAt(BEFORE),
	]);
});

/** A player with both tasks of the pack at `progress`: the ids of the rows. */
async function withTasks(progress: number, status = "active") {
	const { steamId, userId } = await player();
	const tasks = await ChallengeModel.find({}, { setId: 1 }).lean();
	const rows = await UserChallengeModel.insertMany(
		tasks.map(({ _id, setId }) => ({
			challengeId: _id,
			progress,
			receivedAt: new Date("2026-12-24T12:00:00Z"),
			setId,
			status,
			steamId,
			userId,
		}))
	);
	return rows.map(({ _id }) => _id);
}
type RowId = Awaited<ReturnType<typeof withTasks>>[number];

const listOf = (...pairs: [RowId | undefined, number][]) => ({
	[PACK]: Object.fromEntries(
		pairs.map(([id, points]) => [id ? pairKey(id) : "", points])
	),
});

async function rowOf(id: RowId | undefined) {
	const row = await UserChallengeModel.findById(id).lean();
	return [row?.progress, row?.status];
}

describe("points lost after a map change", () => {
	test("come back once, and the other tasks stay as they are", async () => {
		const [raised, other] = await withTasks(10);
		const pairs = listOf([raised, 25]);
		expect(await repairMapChangeOnce({ now: NOW, pairs })).toEqual({
			done: 0,
			players: 1,
			raised: 1,
			skipped: 0,
		});
		expect(await rowOf(raised)).toEqual([35, "active"]);
		expect(await rowOf(other)).toEqual([10, "active"]);
		expect(await repairMapChangeOnce({ now: NOW, pairs })).toBeNull();
		// A run that was cut off before its marker does not count a pair twice.
		await records().deleteOne({ _id: MAP_CHANGE_REPAIR_ID });
		expect(await repairMapChangeOnce({ now: NOW, pairs })).toMatchObject({
			raised: 1,
		});
		expect(await rowOf(raised)).toEqual([35, "active"]);
	});

	test("stop at the goal, and the record can undo them", async () => {
		const [first] = await withTasks(90);
		const pairs = listOf([first, 500]);
		expect(await repairMapChangeOnce({ now: NOW, pairs })).toMatchObject({
			done: 1,
			raised: 1,
		});
		expect(await rowOf(first)).toEqual([GOAL, "completed"]);
		const _id = `${MAP_CHANGE_REPAIR_ID}:${first ? pairKey(first) : ""}`;
		expect(await records().findOne({ _id })).toMatchObject({
			after: { progress: GOAL, status: "completed" },
			before: { progress: 90, status: "active" },
			pack: PACK,
			points: 500,
			userChallengeId: first,
		});
	});

	test("leave a task alone that is finished since", async () => {
		const [first] = await withTasks(GOAL, "completed");
		const pairs = listOf([first, 25]);
		expect(await repairMapChangeOnce({ now: NOW, pairs })).toEqual({
			done: 0,
			players: 0,
			raised: 0,
			skipped: 1,
		});
		expect(await rowOf(first)).toEqual([GOAL, "completed"]);
	});

	test("leave a task out that changed since the visits", async () => {
		await tasksChangedAt(new Date("2026-12-27T12:00:00Z"));
		const [first] = await withTasks(10);
		const pairs = listOf([first, 25]);
		expect(await repairMapChangeOnce({ now: NOW, pairs })).toMatchObject({
			raised: 0,
			skipped: 1,
		});
		expect(await rowOf(first)).toEqual([10, "active"]);
	});

	test("are 56 pairs, each named by a hash and with points", () => {
		const pairs = Object.values(MAP_CHANGE_PAIRS).flatMap((of) =>
			Object.entries(of)
		);
		expect(new Set(pairs.map(([key]) => key)).size).toBe(56);
		for (const [key, points] of pairs) {
			expect(key).toMatch(HASH);
			expect(points).toBeGreaterThan(0);
		}
	});
});
