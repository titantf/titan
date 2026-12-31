// Work package: progression — economy / business-logic tests.
// Runs against the local replica set (the shared test database, src/testing/db.ts).
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	ActivityModel,
	BattlepassProgressModel,
	BattlepassRewardModel,
	CampaignModel,
	ContractModel,
	ContractOfferModel,
	ContractRunModel,
	ContractTaskModel,
	FoundEntryModel,
	GameQuestDefModel,
	InventoryItemModel,
	LedgerEntryModel,
	mongoose,
	PlayerQuestModel,
	ProfileModel,
	QuestModel,
	QuestReportModel,
	StoreItemModel,
} from "@hype/db";

import { job as resetWeekly } from "../../jobs/reset-weekly-rewards";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { weekStamp } from "../game/players-chat/weekly-claim";
import { getBattlepass } from "./battlepass";
import { restockContracts } from "./contracts";
import {
	awardDailyTask,
	claimDailyTask,
	DAILY_COOLDOWN_MS,
	DailyError,
	nextStreak,
	streakGems,
	streakPearls,
} from "./dailies";
import { activeQuests, reportedQuests } from "./quests";

const DB_URL = SERVER_TEST_DB_URL;

let seq = 0;
async function makeProfile(extra: Record<string, unknown> = {}) {
	seq += 1;
	const userId = new mongoose.Types.ObjectId();
	await ProfileModel.create({
		steamId: String(76_561_198_000_000_000n + BigInt(seq)),
		userId,
		...extra,
	});
	return userId;
}

const gemsOf = async (userId: mongoose.Types.ObjectId) =>
	(await ProfileModel.findOne({ userId }).lean())?.gems ?? 0;

beforeAll(async () => {
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	await Promise.all(
		[
			ProfileModel,
			LedgerEntryModel,
			ActivityModel,
			ContractModel,
			ContractOfferModel,
			ContractRunModel,
			ContractTaskModel,
		].map((m) => m.init())
	);
	// Index builds can exceed the 5 s default when the whole suite runs in parallel.
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("streak helpers (legacy collect_dailypost.php)", () => {
	test("gems = streak before claim × 10, streak cycles 1..7", () => {
		expect(streakGems(0)).toBe(0);
		expect(streakGems(1)).toBe(10);
		expect(streakGems(7)).toBe(70);
		expect(nextStreak(0)).toBe(1);
		expect(nextStreak(6)).toBe(7);
		expect(nextStreak(7)).toBe(1);
	});
	test("the first open pearl is what the next post pays", () => {
		for (const streak of [0, 1, 2, 3, 4, 5, 6, 7]) {
			const next = streakPearls(streak).find((p) => !p.done);
			expect(next?.gems).toBe(streakGems(streak));
		}
	});
	test("pearl widget shows three days around the streak", () => {
		// The post that starts a round does not pay day 1: the next one does.
		expect(streakPearls(1).map((p) => [p.day, p.done, p.gems])).toEqual([
			[1, false, 10],
			[2, false, 20],
			[3, false, 30],
		]);
		// The first post ever starts the streak and pays nothing.
		expect(streakPearls(0).map((p) => [p.day, p.done, p.gems])).toEqual([
			[1, false, 0],
			[2, false, 20],
			[3, false, 30],
		]);
		expect(streakPearls(4).map((p) => p.day)).toEqual([3, 4, 5]);
		expect(streakPearls(7).map((p) => p.day)).toEqual([6, 7, 1]);
		// Only day 7 shows the chest (#152).
		expect(streakPearls(7).map((p) => p.chest?.name ?? null)).toEqual([
			null,
			"Uncommon Chest",
			null,
		]);
	});
});

describe("daily rewards", () => {
	test("visit pays 10 gems once per 24h", async () => {
		const userId = await makeProfile();
		const now = new Date("2026-01-01T12:00:00Z");
		const first = await awardDailyTask(userId, "visit", { now });
		expect(first.gems).toBe(10);
		expect(await gemsOf(userId)).toBe(10);

		const again = awardDailyTask(userId, "visit", {
			now: new Date(now.getTime() + DAILY_COOLDOWN_MS),
		});
		await expect(again).rejects.toBeInstanceOf(DailyError);

		await awardDailyTask(userId, "visit", {
			now: new Date(now.getTime() + DAILY_COOLDOWN_MS + 1000),
		});
		expect(await gemsOf(userId)).toBe(20);
		expect(
			await LedgerEntryModel.countDocuments({
				reason: "progression.daily.visit",
				userId,
			})
		).toBe(2);
	});

	test("concurrent claims: exactly one succeeds", async () => {
		const userId = await makeProfile();
		const results = await Promise.allSettled(
			Array.from({ length: 12 }, () => awardDailyTask(userId, "forumThread"))
		);
		const ok = results.filter((r) => r.status === "fulfilled");
		expect(ok).toHaveLength(1);
		for (const r of results) {
			if (r.status === "rejected") {
				expect((r.reason as DailyError).code).toBe("ON_COOLDOWN");
			}
		}
		expect(await gemsOf(userId)).toBe(20);
	});

	test("post streak: pays old streak × 10 and wraps 7 → 1", async () => {
		const userId = await makeProfile({ activityStreak: 7 });
		const res = await awardDailyTask(userId, "post");
		expect(res).toMatchObject({ gems: 70, streak: 1 });
		const profile = await ProfileModel.findOne({ userId }).lean();
		expect(profile?.activityStreak).toBe(1);
		expect(profile?.gems).toBe(70);

		const fresh = await makeProfile();
		const zero = await awardDailyTask(fresh, "post");
		expect(zero).toMatchObject({ gems: 0, streak: 1 });
		expect(await gemsOf(fresh)).toBe(0);
	});

	test("post streak: day 7 also gives one Uncommon chest (#152)", async () => {
		const chest = await StoreItemModel.create({
			legacyId: 2515,
			name: "Uncommon Chest",
			quality: "Uncommon",
			type: "Chest",
		});
		const chestsOf = (userId: mongoose.Types.ObjectId) =>
			InventoryItemModel.countDocuments({ itemId: chest._id, userId });
		const day7 = await makeProfile({ activityStreak: 7 });
		const now = new Date("2026-01-01T12:00:00Z");
		const results = await Promise.allSettled(
			Array.from({ length: 5 }, () => awardDailyTask(day7, "post", { now }))
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(await chestsOf(day7)).toBe(1);
		expect(await gemsOf(day7)).toBe(70);
		expect(await FoundEntryModel.countDocuments({ userId: day7 })).toBe(1);

		// The next post is day 1 again: gems, no chest.
		await awardDailyTask(day7, "post", {
			now: new Date(now.getTime() + DAILY_COOLDOWN_MS + 1000),
		});
		expect(await chestsOf(day7)).toBe(1);

		// Day 6 gives none either.
		const day6 = await makeProfile({ activityStreak: 6 });
		await awardDailyTask(day6, "post", { now });
		expect(await chestsOf(day6)).toBe(0);
	});

	test("REST claim of action tasks requires proof of the action", async () => {
		const userId = await makeProfile();
		const missing = await claimDailyTask(userId, "comment").catch(
			(e: DailyError) => e.code
		);
		expect(missing).toBe("NOT_COMPLETED");

		await ActivityModel.create({ actorId: userId, type: "social.comment" });
		const res = await claimDailyTask(userId, "comment");
		expect(res.gems).toBe(3);
		const twice = await claimDailyTask(userId, "comment").catch(
			(e: DailyError) => e.code
		);
		expect(twice).toBe("ON_COOLDOWN");
	});
});

describe("contract restock (legacy dailyjobs.php)", () => {
	beforeEach(async () => {
		await Promise.all([
			ContractModel.deleteMany({}),
			ContractOfferModel.deleteMany({}),
			ContractRunModel.deleteMany({}),
			ContractTaskModel.deleteMany({}),
		]);
	});

	test("fills up to maxQuantity, honours chance and requires tasks", async () => {
		const full = await ContractModel.create({
			chance: 100,
			expireSeconds: 3600,
			maxQuantity: 3,
		});
		const never = await ContractModel.create({ chance: 0, maxQuantity: 3 });
		const noTasks = await ContractModel.create({ chance: 100, maxQuantity: 2 });
		await ContractTaskModel.create([
			{ contractId: full._id },
			{ contractId: never._id },
		]);
		const now = new Date();
		const first = await restockContracts({ now, rollPercent: () => 50 });
		expect(first.stocked).toBe(3);
		expect(
			await ContractOfferModel.countDocuments({ contractId: full._id })
		).toBe(3);
		expect(
			await ContractOfferModel.countDocuments({ contractId: never._id })
		).toBe(0);
		expect(
			await ContractOfferModel.countDocuments({ contractId: noTasks._id })
		).toBe(0);

		// Running again is a no-op (already full).
		const second = await restockContracts({ now, rollPercent: () => 1 });
		expect(second.stocked).toBe(0);
		expect(await ContractOfferModel.countDocuments({})).toBe(3);

		// "new" mode only restocks contracts with zero offers.
		await ContractOfferModel.deleteOne({ contractId: full._id });
		const onlyEmpty = await restockContracts({
			now,
			onlyEmpty: true,
			rollPercent: () => 1,
		});
		expect(onlyEmpty.stocked).toBe(0);
	});

	test("purges expired offers and runs of disabled contracts", async () => {
		const disabled = await ContractModel.create({
			chance: 100,
			enabled: false,
			maxQuantity: 1,
		});
		const run = await ContractRunModel.create({ contractId: disabled._id });
		await ContractTaskModel.create([
			{ contractId: disabled._id },
			{ runId: run._id },
		]);
		await ContractOfferModel.create({
			contractId: disabled._id,
			expiresAt: new Date(Date.now() + 60_000),
		});
		const enabled = await ContractModel.create({ chance: 0, maxQuantity: 1 });
		await ContractOfferModel.create({
			contractId: enabled._id,
			expiresAt: new Date(Date.now() - 1000),
		});
		const result = await restockContracts();
		expect(result.expiredOffers).toBe(2);
		expect(result.purgedRuns).toBe(1);
		expect(result.purgedTasks).toBe(1);
		expect(await ContractTaskModel.countDocuments({})).toBe(1); // template kept
	});

	test("finished runs of a disabled contract stay, an open one goes (#4606, #5942)", async () => {
		const { _id: contractId } = await ContractModel.create({ enabled: false });
		const runs = await ContractRunModel.create([
			{ completedAt: new Date(), contractId, status: "rewarded" },
			{ completedAt: new Date(), contractId, status: "complete" },
			{ contractId, status: "active" },
		]);
		const kept = runs.slice(0, 2).map((run) => run._id);
		await ContractTaskModel.create(runs.map((run) => ({ runId: run._id })));
		expect(await restockContracts()).toMatchObject({
			purgedRuns: 1,
			purgedTasks: 1,
		});
		expect(await ContractRunModel.countDocuments({})).toBe(2);
		expect(await ContractRunModel.countDocuments({ _id: { $in: kept } })).toBe(
			2
		);
		expect(
			await ContractTaskModel.countDocuments({ runId: { $in: kept } })
		).toBe(2);
	});
});

describe("reset-weekly-rewards job", () => {
	test("reopens earlier weeks only and is idempotent", async () => {
		const startedAt = new Date();
		const thisWeek = weekStamp(startedAt);
		const userId = await makeProfile({
			weekly: { h5: 1, h15: thisWeek - 7, h30: thisWeek },
		});
		const ctx = {
			alert: () => Promise.resolve(),
			log: () => undefined,
			name: "reset-weekly-rewards",
			signal: new AbortController().signal,
			startedAt,
			trigger: "manual" as const,
		};
		expect(await resetWeekly.run(ctx)).toEqual({ notified: 0, reopened: 2 });
		const profile = await ProfileModel.findOne({ userId }).lean();
		// A tier granted this week (in game or on titan.tf) stays granted.
		expect(profile?.weekly).toMatchObject({ h5: 0, h15: 0, h30: thisWeek });
		expect(await resetWeekly.run(ctx)).toEqual({ notified: 0, reopened: 0 });
	});
});

describe("quests and battle pass views", () => {
	test("reported quests: most reported first, then by description", async () => {
		const a = await QuestModel.create({
			description: "Beta",
			points: 5,
			reward: 10,
		});
		const b = await QuestModel.create({ description: "Alpha", points: 5 });
		const c = await QuestModel.create({ description: "Gamma", points: 5 });
		await QuestReportModel.create([
			{ questId: c._id },
			{ questId: c._id },
			{ questId: a._id },
			{ questId: b._id },
		]);
		const rows = await reportedQuests();
		expect(rows.map((r) => [r.description, r.reports, r.hard])).toEqual([
			["Gamma", 2, false],
			["Alpha", 1, false],
			["Beta", 1, true],
		]);
	});

	test("held quests say who counts, as in the game (titantf/titan#1607)", async () => {
		const quest = await QuestModel.create({
			description: "Rocket Launcher Eliminations",
			filter: { v: 1 },
			points: 20,
		});
		await GameQuestDefModel.create({
			code: "kill",
			questId: quest._id,
			type: "All",
		});
		const userId = await makeProfile();
		await PlayerQuestModel.create({
			progress: 3,
			questId: quest._id,
			status: 0,
			steamId: "76561198000009999",
			userId,
		});
		const held = await activeQuests(userId, null);
		expect(held.map((q) => [q.description, q.progress])).toEqual([
			["Rocket Launcher Eliminations (real players)", 3],
		]);
	});

	test("battle pass track includes the top level and hides disabled campaigns", async () => {
		const item = await StoreItemModel.create({
			image: "images/items/x.png",
			name: "#FF0000Red ''Hat''",
			quality: "Mythic",
		});
		const campaign = await CampaignModel.create({
			endsAt: new Date("2026-02-01"),
			name: "Killing Camp",
			slug: "KillingCamp",
			startsAt: new Date("2026-01-01"),
		});
		await BattlepassRewardModel.create([
			{ campaignId: campaign._id, itemId: item._id, level: 1 },
			{ campaignId: campaign._id, itemId: item._id, level: 3 },
		]);
		const userId = await makeProfile({ stats: { battlepassKillingCamp: 2 } });
		const detail = await getBattlepass("killingcamp", userId);
		expect(detail?.levels.map((l) => [l.level, l.items.length])).toEqual([
			[1, 1],
			[2, 0],
			[3, 1],
		]);
		expect(detail?.levels[0]?.items[0]).toMatchObject({
			image: "/assets/images/items/x.png",
			name: "Red 'Hat'",
		});
		expect(detail?.progress).toEqual({
			level: 2,
			maxSwords: 10,
			swords: 0,
			xp: 0,
			xpPerLevel: 100,
		});

		// A row of the season's own XP: what the next level still needs shows.
		await BattlepassProgressModel.create({
			campaignId: campaign._id,
			level: 2,
			userId,
			xp: 40,
		});
		const played = await getBattlepass("killingcamp", userId);
		expect(played?.progress).toMatchObject({
			level: 2,
			xp: 40,
			xpPerLevel: 100,
		});

		await CampaignModel.updateOne({ _id: campaign._id }, { enabled: false });
		expect(await getBattlepass("killingcamp", null)).toBeNull();
	});

	test("legacy swords_<campaign> / battlepass_<campaign> columns are the fallback progress", async () => {
		await CampaignModel.create({
			endsAt: new Date("2026-04-01"),
			name: "Spring Offensive",
			slug: "springoffensive",
			startsAt: new Date("2026-03-01"),
		});
		const userId = await makeProfile({
			campaignProgress: { springoffensive: { level: 4, swords: 7 } },
		});
		const detail = await getBattlepass("springoffensive", userId);
		expect(detail?.progress).toEqual({
			level: 4,
			maxSwords: 10,
			swords: 7,
			xp: 0,
			xpPerLevel: 100,
		});

		// The two original campaigns: level from stats, swords from campaignProgress.
		await CampaignModel.create({
			endsAt: new Date("2026-06-01"),
			name: "Tour of Destruction",
			slug: "tourofdestruction",
			startsAt: new Date("2026-05-01"),
		});
		const veteran = await makeProfile({
			campaignProgress: { tourofdestruction: { swords: 25 } },
			stats: { battlepassTourOfDestruction: 6 },
		});
		const tour = await getBattlepass("tourofdestruction", veteran);
		expect(tour?.progress).toEqual({
			level: 6,
			maxSwords: 10,
			swords: 10,
			xp: 0,
			xpPerLevel: 100,
		});
	});
});
