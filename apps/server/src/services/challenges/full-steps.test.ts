// Campaign steps that staff made to ask for less (titantf/titan#6286): who has
// that much already gets the step finished and paid, once, and nobody else does.
import { beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import {
	ChallengeModel,
	ChallengeRewardModel,
	ChallengeSetModel,
	ChallengeSetRewardModel,
	InventoryItemModel,
	LawModuleModel,
	mongoose,
	UserChallengeModel,
} from "@hype/db";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import { makeItem, setupTestDb } from "../commerce/test-helpers";
import { player } from "../farm/test-helpers";
import { challengeSetDetail, saveChallengeSet } from "./factory-edit";

// Paying uses the game domains, which connect to DATABASE_URL on import.
process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
await import("../game");
const { finishFullSteps } = await import("./full-steps");

setDefaultTimeout(30_000);
setupTestDb("full-steps");

type Id = mongoose.Types.ObjectId;
type Player = Awaited<ReturnType<typeof player>>;

const root = {
	isRoot: true,
	steamId: null,
	userId: new mongoose.Types.ObjectId(),
};
const HOUR_AGO = new Date(Date.now() - 3_600_000);

let moduleId: Id;
let prize: string;
let bonus: string;

beforeAll(async () => {
	moduleId = (await LawModuleModel.create({ code: "kill" }))._id;
	prize = await makeItem({ name: "Trail: Step", type: "Trail" });
	bonus = await makeItem({ name: "Trail: Pack", type: "Trail" });
});

/** A contract of one step that pays the prize, and the bonus for the pack. */
async function makePack(step: Record<string, unknown>) {
	const set = await ChallengeSetModel.create({
		categoryId: new mongoose.Types.ObjectId(),
		enabled: true,
		name: "Pack",
		rewardRequirement: 0,
		unlockAt: HOUR_AGO,
	});
	const { _id: stepId } = await ChallengeModel.create({
		name: "Step",
		setId: set._id,
		...step,
	});
	await ChallengeRewardModel.create({
		challengeId: stepId,
		itemId: prize,
		quantity: 1,
	});
	await ChallengeSetRewardModel.create({
		itemId: bonus,
		quantity: 1,
		setId: set._id,
	});
	return { setId: String(set._id), stepId };
}

type Pack = Awaited<ReturnType<typeof makePack>>;

/** A player who is on the step with this progress. */
async function whoHas(
	{ setId, stepId }: Pack,
	progress: { objectiveProgress?: number[]; progress: number }
): Promise<Player> {
	const who = await player();
	await UserChallengeModel.create({
		...progress,
		challengeId: stepId,
		setId,
		steamId: who.steamId,
		userId: who.userId,
	});
	return who;
}

/** Saves the contract in the editor with other amounts for its step. */
async function setAmounts({ setId }: Pack, points: number[]) {
	const detail = await challengeSetDetail(root, setId);
	await saveChallengeSet(root, setId, {
		...detail,
		steps: detail.steps.map((step) => ({
			description: step.description,
			goal: null,
			id: step.id,
			name: step.name,
			opensAfterHours: step.opensAfterHours,
			points,
			rewards: step.rewards,
		})),
	});
}

const stateOf = async (who: Player) => {
	const [row, prizes, bonuses] = await Promise.all([
		UserChallengeModel.findOne({ userId: who.userId }).lean(),
		InventoryItemModel.countDocuments({ itemId: prize, userId: who.userId }),
		InventoryItemModel.countDocuments({ itemId: bonus, userId: who.userId }),
	]);
	return { bonuses, prizes, progress: row?.progress, status: row?.status };
};

const markOf = async ({ setId }: Pack) =>
	(await ChallengeSetModel.findById(setId, { fullRecheck: 1 }).lean())
		?.fullRecheck ?? null;

describe("a step that asks for less than before", () => {
	test("who has the new amount finishes it, once; who is below goes on", async () => {
		const pack = await makePack({ lawModuleId: moduleId, points: 100 });
		const full = await whoHas(pack, { progress: 60 });
		const busy = await whoHas(pack, { progress: 49 });
		await setAmounts(pack, [50]);
		expect(await markOf(pack)).toBeInstanceOf(Date);
		const { version } = await challengeSetDetail(root, pack.setId);

		expect(await finishFullSteps()).toEqual({
			failed: 0,
			finished: 1,
			packs: 1,
		});
		const paid = {
			bonuses: 1,
			prizes: 1,
			progress: 50,
			status: "completed" as const,
		};
		expect(await stateOf(full)).toEqual(paid);
		expect(await stateOf(busy)).toEqual({
			bonuses: 0,
			prizes: 0,
			progress: 49,
			status: "active",
		});
		expect(await markOf(pack)).toBeNull();
		// The form staff have open stays good.
		expect((await challengeSetDetail(root, pack.setId)).version).toBe(version);

		// Lower once more: only the second player is new.
		await setAmounts(pack, [40]);
		expect(await finishFullSteps()).toMatchObject({ finished: 1, packs: 1 });
		expect(await stateOf(full)).toEqual(paid);
		expect(await stateOf(busy)).toMatchObject({ bonuses: 1, prizes: 1 });
		expect(await finishFullSteps()).toMatchObject({ finished: 0, packs: 0 });
	});

	test("several goals: all of them have to be full", async () => {
		const goal = (name: string) => ({
			lawModuleId: moduleId,
			name,
			points: 10,
		});
		const pack = await makePack({
			completion: "all",
			objectives: [goal("Red"), goal("Blue")],
			points: 2,
		});
		const full = await whoHas(pack, { objectiveProgress: [6, 5], progress: 0 });
		const half = await whoHas(pack, {
			objectiveProgress: [10, 4],
			progress: 1,
		});
		const fresh = await whoHas(pack, { progress: 0 });
		await setAmounts(pack, [5, 5]);

		expect(await finishFullSteps()).toMatchObject({ failed: 0, finished: 1 });
		expect(await stateOf(full)).toEqual({
			bonuses: 1,
			prizes: 1,
			progress: 2,
			status: "completed",
		});
		expect(await stateOf(half)).toMatchObject({ prizes: 0, status: "active" });
		expect(await stateOf(fresh)).toMatchObject({ prizes: 0, status: "active" });
	});

	test("a higher amount leaves no mark; a pack that is off keeps it", async () => {
		const pack = await makePack({ lawModuleId: moduleId, points: 10 });
		const who = await whoHas(pack, { progress: 8 });
		await setAmounts(pack, [20]);
		expect(await markOf(pack)).toBeNull();

		await setAmounts(pack, [8]);
		await ChallengeSetModel.updateOne(
			{ _id: pack.setId },
			{ $set: { enabled: false } }
		);
		expect(await finishFullSteps()).toMatchObject({ packs: 0 });
		expect(await markOf(pack)).toBeInstanceOf(Date);
		await ChallengeSetModel.updateOne(
			{ _id: pack.setId },
			{ $set: { enabled: true } }
		);
		expect(await finishFullSteps()).toMatchObject({ finished: 1, packs: 1 });
		expect(await stateOf(who)).toMatchObject({ prizes: 1 });
	});
});
