// The campaigns of the special game modes (#1977): made once with their goals
// and rewards, hidden while no server has the mode, and the title is paid once
// with the last goal.
import { beforeEach, describe, expect, test } from "bun:test";
import { campaignModes, MODE_CAMPAIGNS } from "@hype/contracts/mode-titles";
import { modeTitleKey } from "@hype/contracts/title-keys";
import {
	ChallengeModel,
	ChallengeSetModel,
	ChallengeSetRewardModel,
	GameServerModel,
	InventoryItemModel,
	LawModuleModel,
	MapPoolModel,
	MapPoolServerModel,
	StoreItemModel,
	TitleGrantModel,
	UserChallengeModel,
} from "@hype/db";
import { LawFilterSchema } from "@hype/game-contract";

import { ensureModeModules } from "../../challenges/mode-modules";
import { MODE_STEP_PREFIX } from "../../challenges/mode-pack-steps";
import { ensureModePacks, type PackInPlay } from "../../challenges/mode-packs";
import { MODE_PACKS } from "../../challenges/mode-packs-data";
import { ROTATIONS_CACHE } from "../../servers/rotations";
import { clearCache } from "../../stats/cache";
import {
	A,
	counters,
	DAY,
	type Id,
	join,
	result,
	seedStore,
	setupSuite,
} from "./challenges-contracts.fixtures";

setupSuite();

const KEYS = MODE_PACKS.map((pack) => pack.key);
const everything = () => true;
const nothing = () => false;
/**
 * Open since yesterday: the sim's clock counts whole seconds, so progress in
 * the second a pack opens would come before it.
 */
const open = (inPlay: PackInPlay = everything) =>
	ensureModePacks(new Date(Date.now() - DAY), inPlay);

/** The objectives every database has; the job makes the ones of a mode. */
async function seedLaws() {
	await ensureModeModules();
	const codes = new Set(
		MODE_PACKS.flatMap((p) => p.steps.map((s) => s.module))
	);
	const have = new Set(await LawModuleModel.distinct("code"));
	await LawModuleModel.insertMany(
		[...codes].filter((code) => !have.has(code)).map((code) => ({ code }))
	);
}

beforeEach(async () => {
	await seedStore();
	await seedLaws();
});

const setOf = async (seasonKey: string) => {
	const set = await ChallengeSetModel.findOne({ seasonKey }).lean();
	if (!set) {
		throw new Error(`no set ${seasonKey}`);
	}
	return set;
};

describe("the list", () => {
	test("has one campaign per mode, each with four to seven goals", () => {
		expect(MODE_PACKS.map((pack) => pack.id).sort()).toEqual(
			(Object.keys(MODE_CAMPAIGNS) as (keyof typeof MODE_CAMPAIGNS)[]).sort()
		);
		for (const { name, steps } of MODE_PACKS) {
			expect([name, steps.length >= 4 && steps.length <= 7]).toEqual([
				name,
				true,
			]);
		}
	});

	test("every goal counts in the mode of its campaign only", () => {
		const steps = MODE_PACKS.flatMap((pack) =>
			pack.steps.map((step) => ({
				...step,
				modes: campaignModes(pack.id),
			}))
		);
		expect(new Set(steps.map((step) => step.key)).size).toBe(steps.length);
		for (const { filter, key, modes } of steps) {
			expect(key.startsWith(MODE_STEP_PREFIX)).toBe(true);
			expect(LawFilterSchema.parse(filter).gamemodes).toEqual({ any: modes });
		}
	});
});

describe("the job", () => {
	test("makes every campaign once, with XP, gems and a title", async () => {
		const made = await open();
		expect(made).toMatchObject({ created: KEYS, missing: [], parked: [] });
		expect(await open()).toMatchObject({
			created: [],
			parked: [],
			unparked: [],
		});

		const set = await setOf("mode-dodgeball");
		expect(set).toMatchObject({
			enabled: true,
			expiresAt: null,
			name: "Return to Sender",
			rewardRequirement: 0,
		});
		const rewards = await ChallengeSetRewardModel.find({
			setId: set._id,
		}).lean();
		const items = await StoreItemModel.find({
			_id: { $in: rewards.map((reward) => reward.itemId) },
		}).lean();
		const paid = rewards.map(({ itemId, quantity }) => {
			const item = items.find((other) => String(other._id) === String(itemId));
			return [item?.titleKey ?? item?.name, quantity] as const;
		});
		expect(new Map(paid)).toEqual(
			new Map([
				["XP", 20_000],
				["Gems", 1000],
				[modeTitleKey("dodgeball"), 1],
			])
		);
	});

	test("hides a campaign with its mode and shows it again", async () => {
		await open((pack) => pack.id !== "bowling");
		expect((await setOf("mode-bowling")).enabled).toBe(false);
		expect((await open()).unparked).toEqual(["mode-bowling"]);
		expect((await setOf("mode-bowling")).enabled).toBe(true);
		expect((await open(nothing)).parked).toEqual(KEYS);
	});

	test("leaves a campaign off that staff switched off", async () => {
		await open();
		await ChallengeSetModel.updateOne(
			{ seasonKey: "mode-bowling" },
			{ $set: { enabled: false } }
		);
		expect((await open()).unparked).toEqual([]);
		expect((await setOf("mode-bowling")).enabled).toBe(false);
	});

	test("a server's tag keeps its mode open without a map pool (#7065)", async () => {
		const pool = await MapPoolModel.create({
			maps: [{ group: "Bowling", map: "bowl_alley" }],
			name: "Bowling only",
		});
		const multi = await GameServerModel.create({
			address: "10.70.65.1:27015",
			tags: ["x1000"],
		});
		const boss = await GameServerModel.create({
			address: "10.70.65.2:27015",
			tags: ["freakfortress"],
		});
		await MapPoolServerModel.create({
			poolId: pool._id,
			readPoolId: pool._id,
			serverId: multi._id,
		});
		clearCache(ROTATIONS_CACHE);
		try {
			await ensureModePacks();
			expect((await setOf("mode-bowling")).enabled).toBe(true);
			expect((await setOf("mode-freakfortress")).enabled).toBe(true);
			expect((await setOf("mode-dodgeball")).enabled).toBe(false);
			await GameServerModel.deleteOne({ _id: boss._id });
			expect((await ensureModePacks()).parked).toEqual(["mode-freakfortress"]);
		} finally {
			await GameServerModel.deleteMany({ _id: { $in: [multi._id, boss._id] } });
			await MapPoolServerModel.deleteOne({ serverId: multi._id });
			await MapPoolModel.deleteOne({ _id: pool._id });
			clearCache(ROTATIONS_CACHE);
		}
	});

	test("makes nothing while no server's maps are known", async () => {
		expect((await ensureModePacks()).created).toEqual([]);
		expect(await ChallengeSetModel.countDocuments({})).toBe(0);
	});
});

/** The player reports the last bit of a step, as the game does. */
async function finish(
	userId: Id,
	step: { _id: Id; points: number; setId: Id }
) {
	const row = await UserChallengeModel.findOneAndUpdate(
		{ challengeId: step._id, userId },
		{
			$set: { completedAt: null, progress: step.points - 1, status: "active" },
			$setOnInsert: { setId: step.setId, steamId: A },
		},
		{ returnDocument: "after", upsert: true }
	).lean();
	const id = counters(A, { [`challenge:${row?._id}`]: 1 });
	expect((await result(id))?.status).toBe("applied");
	const after = await UserChallengeModel.findById(row?._id).lean();
	expect(after?.status).toBe("completed");
}

test("the last goal pays the title, once", async () => {
	await open();
	const userId = await join(A);
	const set = await setOf("mode-bowling");
	const key = modeTitleKey("bowling");
	const title = await StoreItemModel.findOne({ titleKey: key }).lean();
	const has = async () => ({
		copies: await InventoryItemModel.countDocuments({
			itemId: title?._id,
			userId,
		}),
		grants: await TitleGrantModel.countDocuments({
			key,
			removedAt: null,
			userId,
		}),
	});
	const steps = await ChallengeModel.find({ setId: set._id })
		.select("points setId")
		.lean<{ _id: Id; points: number; setId: Id }[]>();
	const last = steps.pop();
	for (const step of steps) {
		// biome-ignore lint/performance/noAwaitInLoops: one goal after the other, as a player does
		await finish(userId, step);
	}
	expect(await has()).toEqual({ copies: 0, grants: 0 });
	if (!last) {
		throw new Error("no goals");
	}
	await finish(userId, last);
	expect(await has()).toEqual({ copies: 1, grants: 1 });
});
