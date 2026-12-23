// The events that write a player's big moments into the feed (issue #755),
// each run through its own service: career XP, item grants, coinflips and the
// jackpot, and the battle pass. Rebirths, titles and guilds are tested in their
// own suites (rebirth.test.ts, titles/award.test.ts, guilds-home-feed.test.ts).
import { beforeEach, describe, expect, test } from "bun:test";

import {
	BattlepassProgressModel,
	BattlepassRewardModel,
	CampaignModel,
	ItemDropModel,
	JackpotModel,
	mongoose,
	PostModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import {
	clearCollections,
	makeUser,
	setupTestDb,
	type TestUser,
} from "../casino/test-helpers";
import { createCoinflip, joinCoinflip } from "../coinflip/coinflips";
import {
	depositToJackpot,
	drawDueRounds,
	ensureCurrentRound,
} from "../coinflip/jackpot";
import { clearInventory, makeStakeItems } from "../coinflip/stake-test-helpers";
import { raiseCareerXp } from "../core/career-xp";
import { xpForLevel } from "../core/level";
import type { EventCtx } from "../game/core/registry";
import { grantBattlepassXp } from "../game/quests-law/battlepass";
import { recordDrops } from "../inventory/item-drops";

setupTestDb("moment_sources");
beforeEach(async () => {
	await clearCollections();
	await clearInventory();
	await Promise.all([ItemDropModel.deleteMany({}), PostModel.deleteMany({})]);
});

const moments = async () =>
	(await PostModel.find({}).lean()).map(({ authorId, kind, payload }) => ({
		by: String(authorId),
		kind: String(kind),
		payload,
	}));

describe("career XP", () => {
	const raise = (user: TestUser, xp: number) =>
		withTransaction((session) =>
			raiseCareerXp({
				line: { reason: "test" },
				milliXp: xp * 1000,
				session,
				userId: user.userId,
			})
		);

	test("a milestone level is posted, the levels between are not", async () => {
		const user = await makeUser();
		await raise(user, xpForLevel(9));
		expect(await moments()).toEqual([]);
		await raise(user, xpForLevel(10) - xpForLevel(9));
		await raise(user, 1000);
		expect(await moments()).toEqual([
			{
				by: user.id,
				kind: "level_up",
				payload: { level: 10, rebirths: 0 },
			},
		]);
	});

	test("a level reached before is never posted", async () => {
		const user = await makeUser();
		await ProfileModel.updateOne(
			{ userId: user.userId },
			{ $set: { score: xpForLevel(60) } }
		);
		await raise(user, 1000);
		expect(await moments()).toEqual([]);
	});
});

describe("item grants", () => {
	const grant = async (
		user: TestUser,
		origin: "chest" | "drop" | "shop",
		qualities: string[]
	) => {
		const defs = await StoreItemModel.insertMany(
			qualities.map((quality, i) => ({
				name: `Find ${i}`,
				price: 100,
				quality,
			}))
		);
		await withTransaction((session) =>
			recordDrops(
				defs.map((def) => ({
					itemId: def._id,
					quantity: 1,
					serials: [],
					steamId: user.steamId,
					userId: user.id,
				})),
				{ origin },
				session
			)
		);
	};

	test("a Legendary find is posted, common ones and purchases are not", async () => {
		const user = await makeUser();
		await grant(user, "shop", ["Legendary"]);
		await grant(user, "drop", ["Common", "Rare"]);
		expect(await moments()).toEqual([]);
		await grant(user, "chest", ["Common", "Legendary"]);
		expect(await moments()).toEqual([
			{
				by: user.id,
				kind: "rare_drop",
				payload: {
					how: "unbox",
					items: [{ name: "Find 1", quality: "Legendary" }],
					total: 1,
				},
			},
		]);
	});

	test("a private inventory posts no finds", async () => {
		const user = await makeUser();
		await ProfileModel.updateOne(
			{ userId: user.userId },
			{ $set: { "settings.privateInventory": true } }
		);
		await grant(user, "drop", ["Legendary"]);
		expect(await moments()).toEqual([]);
	});
});

describe("casino", () => {
	const flip = async (cents: number) => {
		const host = await makeUser();
		const joiner = await makeUser();
		const { number } = await createCoinflip(
			host,
			1,
			await makeStakeItems(host, [cents])
		);
		const { won } = await joinCoinflip(
			joiner,
			number,
			await makeStakeItems(joiner, [cents])
		);
		return { number, winner: won ? joiner : host };
	};

	test("a big coinflip is posted for its winner alone, a small one is not", async () => {
		await flip(1000);
		expect(await moments()).toEqual([]);
		const { number, winner } = await flip(5000);
		expect(await moments()).toEqual([
			{
				by: winner.id,
				kind: "coinflip_win",
				payload: { number, valueCents: 10_000, wins: 1 },
			},
		]);
	});

	test("a big jackpot is posted for its winner", async () => {
		const { round } = await ensureCurrentRound();
		const players = [await makeUser(), await makeUser()];
		for (const player of players) {
			// biome-ignore lint/performance/noAwaitInLoops: deposits come one after another
			await depositToJackpot(
				player,
				round,
				await makeStakeItems(player, [4000])
			);
		}
		const open = await JackpotModel.findOne({ round }).lean();
		await drawDueRounds(new Date((open?.drawAt?.getTime() ?? 0) + 1000));
		const ended = await JackpotModel.findOne({ round }).lean();
		expect(await moments()).toEqual([
			{
				by: String(ended?.winnerId),
				kind: "jackpot_win",
				payload: { chance: 50, round, valueCents: 8000, wins: 1 },
			},
		]);
	});
});

describe("battle pass", () => {
	test("the last level is posted once, the levels before it are not", async () => {
		await Promise.all([
			BattlepassProgressModel.deleteMany({}),
			BattlepassRewardModel.deleteMany({}),
			CampaignModel.deleteMany({}),
		]);
		const user = await makeUser();
		const now = new Date();
		const campaign = await CampaignModel.create({
			enabled: true,
			endsAt: new Date(now.getTime() + 86_400_000),
			name: "Season 9",
			slug: "season-9",
			startsAt: new Date(now.getTime() - 86_400_000),
		});
		await BattlepassRewardModel.create({
			campaignId: campaign._id,
			itemId: new mongoose.Types.ObjectId(),
			level: 2,
		});
		const grant = () =>
			withTransaction((session) =>
				grantBattlepassXp(
					// The parts of a game event that the grant reads.
					{
						notice: () => undefined,
						occurredAt: now,
						rewards: { grant: () => Promise.resolve({ items: [] }) },
						session,
						touch: () => undefined,
					} as unknown as EventCtx,
					{
						reward: { amount: 100, kind: "battlepassXp" },
						steamId: user.steamId,
						userId: user.userId,
					}
				)
			);
		await grant();
		expect(await moments()).toEqual([]);
		await grant();
		await grant();
		expect(await moments()).toEqual([
			{
				by: user.id,
				kind: "battlepass_done",
				payload: { level: 2, name: "Season 9", slug: "season-9" },
			},
		]);
	});
});
