// The Attack on Teufort packs of Arena, Player Destruction and Payload Race
// (#1626): made once, like the King of the Hill pack, and only for modes whose
// maps the MvM servers play.
import { beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";

import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeRewardModel,
	ChallengeSetModel,
	ChallengeSetRewardModel,
	LawModuleModel,
} from "@hype/db";
import { LawFilterSchema } from "@hype/game-contract";

import {
	AOT_MODE_PACKS,
	ensureAotModePacks,
} from "../../challenges/aot-mode-packs";
import { AOT_STEP_XP, AOT_UNLOCK_AT } from "../../challenges/aot-packs";
import {
	type Id,
	seedStore,
	setupSuite,
} from "./challenges-contracts.fixtures";

setupSuite();

const ROOT = new URL("../../../../../../", import.meta.url);
const KEYS = AOT_MODE_PACKS.map((pack) => pack.key);
const STEPS = AOT_MODE_PACKS.flatMap((pack) => pack.steps);

let categoryId: Id;

beforeEach(async () => {
	const store = await seedStore();
	await LawModuleModel.insertMany(
		[...new Set(STEPS.map((s) => s.code))].map((code) => ({ code }))
	);
	const category = await ChallengeCategoryModel.create({
		enabled: true,
		name: "Attack on Teufort",
	});
	categoryId = category._id;
	const koth = await ChallengeSetModel.create({
		categoryId,
		enabled: true,
		legacyId: 76,
		name: "King of the Hill",
		rewardRequirement: 5,
	});
	await ChallengeSetRewardModel.create({
		itemId: store.get(2303),
		quantity: 750,
		setId: koth._id,
	});
});

describe("the Attack on Teufort packs of the new modes", () => {
	test("every step has a rule the game can read, on the maps of its mode", () => {
		for (const pack of AOT_MODE_PACKS) {
			expect(pack.steps).toHaveLength(7);
			for (const { filter } of pack.steps) {
				expect(LawFilterSchema.parse(filter)).toEqual(filter);
				expect(filter.gamemodes).toEqual({ any: ["*attack on teufort"] });
				expect(filter.maps?.any?.map((m) => m.pattern)).toEqual([
					pack.mapPrefix,
				]);
			}
		}
		expect(new Set(STEPS.map((s) => s.key)).size).toBe(STEPS.length);
	});

	test("the MvM servers play its maps, no other map counts, and it has a picture", () => {
		const maps = readFileSync(
			new URL("game/server/rotations/mvm.txt", ROOT),
			"utf8"
		)
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line && !line.startsWith("//"));
		for (const { id, mapPrefix } of AOT_MODE_PACKS) {
			const counted = maps.filter((map) => map.includes(mapPrefix));
			expect(counted.length).toBeGreaterThan(1);
			expect(counted.every((map) => map.startsWith(mapPrefix))).toBe(true);
			expect(
				existsSync(
					new URL(`apps/web/public/art/challenges/aot/${id}.webp`, ROOT)
				)
			).toBe(true);
		}
	});

	test("they are made once, like the King of the Hill pack", async () => {
		expect(await ensureAotModePacks()).toEqual({ created: KEYS, missing: [] });
		const sets = await ChallengeSetModel.find({
			seasonKey: { $in: KEYS },
		}).lean();
		expect(sets).toHaveLength(3);
		for (const set of sets) {
			expect(set).toMatchObject({
				enabled: true,
				rewardRequirement: 5,
				unlockAt: AOT_UNLOCK_AT,
			});
			expect(String(set.categoryId)).toBe(String(categoryId));
			const setId = set._id;
			// biome-ignore lint/performance/noAwaitInLoops: three packs
			const bonus = await ChallengeSetRewardModel.find({ setId }).lean();
			expect(bonus.map((b) => b.quantity)).toEqual([750]);
			expect(await ChallengeModel.countDocuments({ setId })).toBe(7);
		}
		const rewards = await ChallengeRewardModel.find({}).lean();
		expect(rewards).toHaveLength(STEPS.length);
		expect(rewards.every((r) => r.quantity === AOT_STEP_XP)).toBe(true);
		expect(await ensureAotModePacks()).toEqual({ created: [], missing: [] });
	});

	test("a pack staff turn off stays off", async () => {
		await ensureAotModePacks();
		await ChallengeSetModel.updateOne(
			{ seasonKey: "aot-arena" },
			{ $set: { enabled: false } }
		);
		await ensureAotModePacks();
		const arena = await ChallengeSetModel.findOne({
			seasonKey: "aot-arena",
		}).lean();
		expect(arena?.enabled).toBe(false);
	});

	test("nothing is made while a goal is missing, or without the old packs", async () => {
		await LawModuleModel.deleteOne({ code: "assist" });
		expect(await ensureAotModePacks()).toEqual({
			created: [],
			missing: ["assist"],
		});
		await ChallengeSetModel.deleteMany({});
		expect(await ensureAotModePacks()).toEqual({ created: [], missing: [] });
	});
});
