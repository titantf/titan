// A level reached by XP outside the reward kernel (farm crops, Daily Games,
// Fort Fortune maps, legends tiers, season rewards, the collection book,
// finished artworks) pays its credits and its chest, once.
import { describe, expect, test } from "bun:test";
import {
	ART_PIECE_NUMBERS,
	ARTWORKS,
	type Artwork,
	pieceLegacyId,
} from "@hype/contracts/art-pieces";
import { farmCrop } from "@hype/contracts/farm-catalog";
import { seasonRewardTier } from "@hype/contracts/season-rewards";
import {
	FarmPlotModel,
	InventoryItemModel,
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	SeasonModel,
	SeasonStandingModel,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import {
	A,
	joined,
	profileOf,
	seedChests,
	setupEconomyTests,
	simServer,
} from "../game/economy/economy.fixtures";
import { ensureArtItems } from "../inventory/art-items";
import { finishArtwork } from "../inventory/art-progress";
import { slotIntoCollection } from "../inventory/collection";
import { grantItems } from "../inventory/testing";
import { paySeasonRewards } from "../progression/seasons/rewards";
import { grantProfileXp } from "./grant-xp";
import { calculateLevel } from "./level";

setupEconomyTests();

/** Level 2 starts at 2,000 XP. */
const BEFORE_LEVEL_2 = 1999;

const setScore = (score: number) =>
	ProfileModel.updateOne({ steamId: A }, { $set: { score } });

async function playerWith(score: number) {
	await seedChests();
	await joined(await simServer(), A);
	await setScore(score);
	return (await profileOf(A))?.userId as mongoose.Types.ObjectId;
}

const harvestLine = () => ({
	reason: "farm.harvest",
	ref: { id: new mongoose.Types.ObjectId(), type: "FarmHarvest" },
});

const earn = (
	userId: mongoose.Types.ObjectId,
	xp: number,
	line: Parameters<typeof grantProfileXp>[2] = harvestLine()
) => withTransaction((session) => grantProfileXp(userId, xp, line, session));

const chestsOf = (userId: mongoose.Types.ObjectId) =>
	InventoryItemModel.countDocuments({ userId });

describe("grantProfileXp", () => {
	test("the level it reaches pays credits and a chest, once", async () => {
		const userId = await playerWith(BEFORE_LEVEL_2);
		const line = harvestLine();
		expect(await earn(userId, 15, line)).toBe(15);
		expect(await chestsOf(userId)).toBe(1);
		const rows = await LedgerEntryModel.find({ userId }).lean();
		expect(rows.map((r) => [r.currency, r.reason, r.refType])).toEqual([
			["credits", "site:levelUp", "FarmHarvest"],
		]);
		expect(String(rows[0]?.refId)).toBe(String(line.ref.id));
		// The bonus credits for play look at this (../game/core/play-credits.ts).
		expect(rows[0]?.meta).toMatchObject({ type: "site.farm.harvest" });
		const credits = (await profileOf(A))?.credits ?? 0;
		expect(credits).toBeGreaterThanOrEqual(100);

		// More XP inside the same level pays nothing more.
		await earn(userId, 15);
		expect(await chestsOf(userId)).toBe(1);
		expect((await profileOf(A))?.credits).toBe(credits);
	});

	test("XP that crosses several levels pays every one of them", async () => {
		const userId = await playerWith(BEFORE_LEVEL_2);
		await earn(userId, 2001);
		const levels = calculateLevel(BEFORE_LEVEL_2 + 2001) - 1;
		expect(levels).toBe(3);
		expect(await chestsOf(userId)).toBe(levels);
		expect((await profileOf(A))?.credits).toBeGreaterThanOrEqual(100 * levels);
	});

	test("XP that reaches no level pays only the XP", async () => {
		const userId = await playerWith(100);
		await earn(userId, 15);
		expect((await profileOf(A))?.score).toBe(115);
		expect(await chestsOf(userId)).toBe(0);
		expect(await LedgerEntryModel.countDocuments({ userId })).toBe(0);
	});
});

describe("the other sources pay the levels they reach", () => {
	/** The levels above 1 the player has now, and what was paid for them. */
	async function paidLevels(userId: mongoose.Types.ObjectId) {
		const chestIds = (await StoreItemModel.distinct("_id", {
			type: "Chest",
		})) as mongoose.Types.ObjectId[];
		const rows = await LedgerEntryModel.find({
			reason: "site:levelUp",
			userId,
		}).lean();
		return {
			chests: await InventoryItemModel.countDocuments({
				itemId: { $in: chestIds },
				userId,
			}),
			levels: calculateLevel((await profileOf(A))?.score ?? 0) - 1,
			sources: rows.map((r) => r.refType),
		};
	}

	test("an item put in the collection book", async () => {
		const userId = await playerWith(BEFORE_LEVEL_2);
		const owner = { steamId: A, userId };
		const item = await StoreItemModel.create({
			legacyId: 990_001,
			name: "Test Trail",
			price: 100,
			quality: "Rare",
			type: "Trail",
		});
		const [copy] = await grantItems(owner, item._id);
		const { reward } = await slotIntoCollection(owner, String(copy));
		expect(reward).toBe(100);
		expect(await paidLevels(userId)).toEqual({
			chests: 1,
			levels: 1,
			sources: ["InventoryItem"],
		});
	});

	test("the first finish of an artwork, for a user id as text", async () => {
		const userId = await playerWith(BEFORE_LEVEL_2);
		const owner = { steamId: A, userId: String(userId) };
		const [art] = ARTWORKS as readonly [Artwork, ...Artwork[]];
		await ensureArtItems();
		for (const number of ART_PIECE_NUMBERS) {
			// biome-ignore lint/performance/noAwaitInLoops: one grant at a time
			const piece = await StoreItemModel.findOne({
				legacyId: pieceLegacyId(art, number),
			}).lean();
			await grantItems(owner, String(piece?._id));
		}
		await finishArtwork(owner, art.id, 0);
		const paid = await paidLevels(userId);
		expect(paid.levels).toBeGreaterThan(1);
		expect(paid.chests).toBe(paid.levels);
		expect(paid.sources).toEqual(["ArtFinish"]);
	});

	test("the XP of a season place, once", async () => {
		const userId = await playerWith(BEFORE_LEVEL_2);
		const rank = 11;
		await SeasonModel.create({
			endsAt: new Date("2026-12-01T00:00:00Z"),
			name: "Season 1",
			number: 1,
			startsAt: new Date("2026-11-01T00:00:00Z"),
			status: "frozen",
		});
		await SeasonStandingModel.create({
			level: 1,
			rank,
			season: 1,
			steamId: A,
			userId,
			xp: 500,
		});
		expect((await paySeasonRewards(1))?.paid).toBe(1);
		await paySeasonRewards(1);
		const tier = seasonRewardTier(rank);
		const paid = await paidLevels(userId);
		expect((await profileOf(A))?.score).toBe(BEFORE_LEVEL_2 + (tier?.xp ?? 0));
		expect(paid.levels).toBeGreaterThan(1);
		expect(paid.chests).toBe(paid.levels + (tier?.chests.count ?? 0));
		expect(paid.sources).toEqual(["SeasonReward"]);
	});
});

test("a harvest in game pays the level it reaches and says so, once", async () => {
	await seedChests();
	const sim = await simServer();
	await joined(sim, A);
	sim.emit("farm.plant", A, { cropId: "squash" }, { immediate: true });
	await sim.flush();
	await FarmPlotModel.updateOne(
		{ steamId: A },
		{ $set: { "crops.0.water": farmCrop("squash").water } }
	);
	await setScore(BEFORE_LEVEL_2);

	sim.emit("farm.harvest", A, {}, { immediate: true });
	const { responses } = await sim.flush({ dropResponse: true });
	await sim.drain();
	const notices = responses.flatMap((r) => r.body?.notices ?? []);
	const about = (kind: string) =>
		notices.filter((n) => n.kind === kind).map((n) => n.data);
	expect(about("economy.levelUp")).toEqual([{ from: 1, level: 2 }]);
	expect(about("economy.levelReward")).toMatchObject([
		{ chests: [{ qty: 1 }], from: 1, level: 2, levels: 1 },
	]);
	expect(
		await LedgerEntryModel.countDocuments({ reason: "game:levelUp" })
	).toBe(1);
});
