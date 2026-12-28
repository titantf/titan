// A player stays on the server over a map change: their list is then the one of
// the new map, and what they do there counts (titantf/titan#727).
import { beforeEach, describe, expect, test } from "bun:test";
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	GamePlayerRevModel,
	GameServerModel,
	UserChallengeModel,
} from "@hype/db";
import {
	ChallengesSectionSchema,
	MAX_GAME_CHALLENGES,
} from "@hype/game-contract";

import { seedLive } from "../../servers/live-state/testing";
import { createSimServer } from "../testing/sim";
import {
	A,
	counters,
	DAY,
	type Id,
	join,
	sectionOf,
	seedModules,
	setupSuite,
	suite,
} from "./challenges-contracts.fixtures";

setupSuite();
beforeEach(async () => {
	suite.sim = await createSimServer(suite.app, { tags: ["mvm"] });
});

const BEFORE = "mvm_ghost_town";
const NEXT = "mvm_decoy";
const TASK = "Deal Damage on Decoy";

/** The website hears that the server plays `map` since `at`. */
async function serverPlays(map: string, at = new Date()): Promise<void> {
	const server = await GameServerModel.findById(suite.sim.serverId);
	if (!server) {
		throw new Error("no server");
	}
	await seedLive(server._id, { map }, at);
}

/** More tasks for any map than a game holds, and one for the next map. */
async function seedTasks(userId: Id): Promise<string> {
	const { damage } = await seedModules();
	const unlockAt = new Date(Date.now() - DAY);
	const category = await ChallengeCategoryModel.create({
		description: "Many",
		name: "Many",
	});
	const set = await ChallengeSetModel.create({
		categoryId: category._id,
		description: "Many",
		enabled: true,
		name: "Many",
		unlockAt,
	});
	const other = { lawModuleId: damage, points: 1000, setId: set._id, unlockAt };
	const tasks = await ChallengeModel.insertMany([
		...Array.from({ length: MAX_GAME_CHALLENGES }, (_, i) => ({
			...other,
			filter: { v: 1 },
			name: `Any map ${i}`,
		})),
		{
			...other,
			filter: {
				maps: { any: [{ match: "exact", pattern: "mvm_decoy_Ambush" }] },
				v: 1,
			},
			name: TASK,
		},
	]);
	const rows = await UserChallengeModel.insertMany(
		tasks.map((task) => ({
			challengeId: task._id,
			setId: set._id,
			steamId: A,
			userId,
		}))
	);
	return String(rows.at(-1)?._id);
}

async function namesInGame(): Promise<string[]> {
	const snap = await suite.sim.snapshot(A, { sections: ["challenges"] });
	return ChallengesSectionSchema.parse(sectionOf(snap, "challenges")).items.map(
		(item) => item.name
	);
}

const revOf = async () => (await suite.sim.revs([A])).revs[A]?.challenges ?? "";

/** Sends `points` for the task; what it has then. */
async function progressAfter(id: string, points: number): Promise<number> {
	counters(A, { [`challenge:${id}`]: points });
	await suite.sim.flush();
	return (await UserChallengeModel.findById(id).lean())?.progress ?? 0;
}

describe("a map change with the player on the server", () => {
	test("brings the tasks of the new map, and the game is told to ask", async () => {
		await serverPlays(BEFORE, new Date(Date.now() - 60_000));
		suite.sim.map = BEFORE;
		const id = await seedTasks(await join(A));
		expect(await namesInGame()).not.toContain(TASK);

		await GamePlayerRevModel.deleteMany({ steamId: A });
		const before = await revOf();
		suite.sim.mapChange(NEXT);
		await serverPlays(NEXT);
		expect(await revOf()).not.toBe(before);
		const names = await namesInGame();
		expect(names).toHaveLength(MAX_GAME_CHALLENGES);
		expect(names).toContain(TASK);
		expect(await progressAfter(id, 5)).toBe(5);
	});

	test("points for a task that is not in the new list still count", async () => {
		await serverPlays(NEXT, new Date(Date.now() - 60_000));
		suite.sim.map = NEXT;
		const id = await seedTasks(await join(A));
		expect(await namesInGame()).toContain(TASK);
		suite.sim.mapChange(BEFORE);
		await serverPlays(BEFORE);
		expect(await namesInGame()).not.toContain(TASK);
		expect(await progressAfter(id, 5)).toBe(5);
	});
});

test("who joined on a map the website has not heard of yet gets its tasks", async () => {
	await serverPlays("mvm_bigrock", new Date(Date.now() - 120_000));
	await serverPlays(BEFORE, new Date(Date.now() - 60_000));
	suite.sim.map = NEXT;
	await seedTasks(await join(A));
	expect(await namesInGame()).toContain(TASK);
});
