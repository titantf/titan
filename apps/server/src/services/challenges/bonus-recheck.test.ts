// The bonus of a campaign contract that staff made shorter (titantf/titan#5271):
// who had done enough by then gets it, once, and nobody else does.
import { beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import {
	ChallengeModel,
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
import { recheckBonuses } from "./bonus-recheck";
import {
	challengeSetDetail,
	type EditSetInput,
	saveChallengeSet,
} from "./factory-edit";

// Paying uses the game domains, which connect to DATABASE_URL on import.
process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
await import("../game");

setDefaultTimeout(30_000);
setupTestDb("bonus-recheck");

type Id = mongoose.Types.ObjectId;
type Player = Awaited<ReturnType<typeof player>>;

const root = {
	isRoot: true,
	steamId: null,
	userId: new mongoose.Types.ObjectId(),
};
const HOUR_AGO = new Date(Date.now() - 3_600_000);
/** Before a paid bonus was written down. */
const LONG_AGO = new Date("2026-12-20T12:00:00Z");

let moduleId: Id;
let prize: string;

beforeAll(async () => {
	moduleId = (await LawModuleModel.create({ code: "kill" }))._id;
	prize = await makeItem({ name: "Trail: Prize", type: "Trail" });
});

/** A contract of four steps that pays the prize as its bonus. */
async function makePack(rewardRequirement: number) {
	const set = await ChallengeSetModel.create({
		categoryId: new mongoose.Types.ObjectId(),
		enabled: true,
		name: "Pack",
		rewardRequirement,
	});
	const steps = await ChallengeModel.insertMany(
		["One", "Two", "Three", "Four"].map((name, position) => ({
			lawModuleId: moduleId,
			name,
			points: 5,
			position,
			setId: set._id,
		}))
	);
	await ChallengeSetRewardModel.create({
		itemId: prize,
		quantity: 1,
		setId: set._id,
	});
	return { setId: String(set._id), stepIds: steps.map((step) => step._id) };
}

type Pack = Awaited<ReturnType<typeof makePack>>;

/** A player who finished the first `n` steps. */
async function whoDid(
	{ setId, stepIds }: Pack,
	n: number,
	completedAt = HOUR_AGO
): Promise<Player> {
	const who = await player();
	await UserChallengeModel.insertMany(
		stepIds.slice(0, n).map((challengeId) => ({
			challengeId,
			completedAt,
			progress: 5,
			setId,
			status: "completed",
			steamId: who.steamId,
			userId: who.userId,
		}))
	);
	return who;
}

/** Saves the contract in the editor with `change` made to its form. */
async function edit(
	{ setId }: Pack,
	change: (form: EditSetInput) => Partial<EditSetInput>
) {
	const detail = await challengeSetDetail(root, setId);
	const form: EditSetInput = {
		...detail,
		steps: detail.steps.map((step) => ({
			description: step.description,
			goal: null,
			id: step.id,
			name: step.name,
			opensAfterHours: step.opensAfterHours,
			points: step.goals.map((goal) => goal.points),
			rewards: [],
		})),
	};
	await saveChallengeSet(root, setId, { ...form, ...change(form) });
}

const prizesOf = (who: Player) =>
	InventoryItemModel.countDocuments({ itemId: prize, userId: who.userId });

const markOf = async ({ setId }: Pack) =>
	(await ChallengeSetModel.findById(setId, { bonusRecheck: 1 }).lean())
		?.bonusRecheck ?? null;

describe("the bonus of a contract made shorter", () => {
	test("a step taken out: who did the rest gets it, once", async () => {
		const pack = await makePack(0);
		const done = await whoDid(pack, 3);
		const busy = await whoDid(pack, 2);
		await edit(pack, ({ steps }) => ({ steps: steps.slice(0, 3) }));
		expect(await markOf(pack)).toMatchObject({ need: 4 });
		expect(await prizesOf(done)).toBe(0);

		expect(await recheckBonuses()).toEqual({
			failed: 0,
			packs: 1,
			paid: 1,
			unsure: 0,
		});
		expect(await prizesOf(done)).toBe(1);
		expect(await prizesOf(busy)).toBe(0);
		expect(await markOf(pack)).toBeNull();

		// Shorter once more: the first player has it, now the second is done.
		await edit(pack, () => ({ rewardRequirement: 2 }));
		expect(await recheckBonuses()).toMatchObject({ packs: 1, paid: 1 });
		expect(await prizesOf(done)).toBe(1);
		expect(await prizesOf(busy)).toBe(1);
		expect(await recheckBonuses()).toMatchObject({ packs: 0, paid: 0 });
	});

	test("fewer steps asked for: also who did more than that", async () => {
		const pack = await makePack(4);
		const exact = await whoDid(pack, 2);
		const more = await whoDid(pack, 3);
		// The full number was paid when the last step was finished.
		const full = await whoDid(pack, 4);
		await edit(pack, () => ({ rewardRequirement: 2 }));

		expect(await recheckBonuses()).toMatchObject({ failed: 0, paid: 2 });
		expect(await prizesOf(exact)).toBe(1);
		expect(await prizesOf(more)).toBe(1);
		expect(await prizesOf(full)).toBe(0);
	});

	test("nothing is owed without a bonus before, or for a longer contract", async () => {
		const without = await makePack(-1);
		const longer = await makePack(2);
		await edit(without, () => ({ rewardRequirement: 2 }));
		await edit(longer, () => ({ rewardRequirement: 3 }));
		expect(await markOf(without)).toBeNull();
		expect(await markOf(longer)).toBeNull();
		expect(await recheckBonuses()).toMatchObject({ packs: 0 });
	});

	test("who may have been paid before it was written down is left out", async () => {
		const pack = await makePack(3);
		const old = await whoDid(pack, 2, LONG_AGO);
		await edit(pack, () => ({ rewardRequirement: 2 }));
		expect(await recheckBonuses()).toMatchObject({ paid: 0, unsure: 1 });
		expect(await prizesOf(old)).toBe(0);
		expect(await markOf(pack)).toBeNull();
	});

	test("the form staff have open stays good after the payment", async () => {
		const pack = await makePack(4);
		await edit(pack, () => ({ rewardRequirement: 3 }));
		const { version } = await challengeSetDetail(root, pack.setId);
		await recheckBonuses();
		expect((await challengeSetDetail(root, pack.setId)).version).toBe(version);
	});
});
