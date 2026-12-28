// The season's community goal (#532, ./goal.ts and ./goal-view.ts), against the
// local replica set: made once from the right pace, milestones stamped once,
// chests paid once per player, the boost of 60%, and the closing of a season.
// Shared setup in seasons.fixtures.ts.
import { beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import {
	EventBoostModel,
	EventModel,
	InventoryItemModel,
	NotificationModel,
	SeasonGoalModel,
	SeasonGoalRewardModel,
	SeasonModel,
	SeasonPlayerModel,
	StoreItemModel,
	UserModel,
} from "@hype/db";

import { CHEST_ITEM_IDS } from "../../game/economy/levelup";
import { clearCache } from "../../stats/cache";
import { runSeasonGoals } from "./goal";
import { seasonGoalView } from "./goal-view";
import { ensureSeasons } from "./seasons";
import {
	DEC_2026,
	makePlayer,
	NOV_2026,
	setupSeasonsDatabase,
} from "./seasons.fixtures";

const HOUR = 3600;
const GOALS = { healing: 3000, kills: 300, rounds: 30 };

setupSeasonsDatabase();

const COLLECTIONS = [
	EventBoostModel,
	EventModel,
	InventoryItemModel,
	NotificationModel,
	SeasonGoalModel,
	SeasonGoalRewardModel,
	StoreItemModel,
	UserModel,
] as const;

beforeAll(async () => {
	await Promise.all(COLLECTIONS.map((m) => m.init()));
});

beforeEach(async () => {
	await Promise.all([
		EventBoostModel.deleteMany({}),
		EventModel.deleteMany({}),
		InventoryItemModel.deleteMany({}),
		NotificationModel.deleteMany({}),
		SeasonGoalModel.deleteMany({}),
		SeasonGoalRewardModel.deleteMany({}),
		StoreItemModel.deleteMany({}),
		UserModel.deleteMany({}),
	]);
	await StoreItemModel.create(
		Object.entries(CHEST_ITEM_IDS).map(([quality, legacyId]) => ({
			legacyId,
			name: "Chest",
			quality,
		}))
	);
	await ensureSeasons(NOV_2026);
});

/** A player with an account and these stats in Season 1. */
async function player(
	stats: Record<string, number>,
	account: Record<string, unknown> = {}
) {
	const p = await makePlayer();
	await UserModel.create({
		_id: p.userId,
		email: `${p.steamId}@steam.invalid`,
		name: p.steamId,
		steamId: p.steamId,
		...account,
	});
	await SeasonPlayerModel.create({ ...p, season: 1, stats });
	return p;
}

const withGoal = () => SeasonGoalModel.create({ goals: GOALS, season: 1 });

const chestsOf = (p: { steamId: string }) =>
	InventoryItemModel.countDocuments({ steamId: p.steamId });

describe("the goal", () => {
	test("Season 1 gets it from its own pace, after a week, once", async () => {
		await player({ healing: 28_000_000, kills: 1400, roundsWon: 140 });
		const early = await runSeasonGoals(new Date("2026-11-05T00:00:00Z"));
		expect(early.opened).toBe(false);
		// 28 days of 30: a pace of 50 kills a day, plus a tenth.
		const now = new Date("2026-11-29T00:00:00Z");
		expect((await runSeasonGoals(now)).opened).toBe(true);
		expect((await runSeasonGoals(now)).opened).toBe(false);
		const goal = await SeasonGoalModel.findOne({ season: 1 }).lean();
		expect(goal?.goals).toMatchObject({ kills: 1700, rounds: 170 });
	});

	test("a later season waits for the frozen one before it", async () => {
		await player({ kills: 3000 });
		await ensureSeasons(DEC_2026);
		expect((await runSeasonGoals(DEC_2026)).opened).toBe(false);
		await SeasonModel.updateOne({ number: 1 }, { $set: { status: "frozen" } });
		expect((await runSeasonGoals(DEC_2026)).opened).toBe(true);
		const goal = await SeasonGoalModel.findOne({ season: 2 }).lean();
		expect(goal?.goals).toMatchObject({ kills: 3500, rounds: 100 });
	});
});

describe("milestones", () => {
	test("pay each qualified player once per milestone, also in a parallel run", async () => {
		await withGoal();
		const stats = { healing: 1350, kills: 135, timePlayed: 3 * HOUR };
		const [a, late, idle, banned, bot] = await Promise.all([
			player({ ...stats, roundsWon: 14 }),
			player({ kills: 1, timePlayed: HOUR }),
			player({ timePlayed: 9 * HOUR }),
			player({ kills: 1, timePlayed: 9 * HOUR }, { banned: true }),
			player({ kills: 900, timePlayed: 9 * HOUR }, { seasonExcluded: true }),
		]);
		await Promise.all([runSeasonGoals(NOV_2026), runSeasonGoals(NOV_2026)]);
		await runSeasonGoals(NOV_2026);
		// 45%: the Uncommon and the Rare chest.
		expect(await chestsOf(a)).toBe(2);
		for (const p of [late, idle, banned, bot]) {
			// biome-ignore lint/performance/noAwaitInLoops: four reads of a test
			expect(await chestsOf(p)).toBe(0);
		}
		// Qualifies later: gets what is reached already.
		await SeasonPlayerModel.updateOne(
			{ season: 1, steamId: late.steamId },
			{ $set: { "stats.timePlayed": 2 * HOUR } }
		);
		expect((await runSeasonGoals(NOV_2026)).chests).toBe(2);
		expect(await chestsOf(late)).toBe(2);
		expect(
			await NotificationModel.countDocuments({ type: "season.goal" })
		).toBe(4);
	});

	test("60% starts double XP for everyone for two days, once", async () => {
		const goal = await withGoal();
		await player({ healing: 3000, kills: 300, timePlayed: 3 * HOUR });
		await runSeasonGoals(NOV_2026);
		await runSeasonGoals(NOV_2026);
		const events = await EventModel.find().lean();
		expect(events).toHaveLength(1);
		expect(String(events[0]?._id)).toBe(String(goal._id));
		expect(events[0]?.endAt).toEqual(
			new Date(NOV_2026.getTime() + 48 * HOUR * 1000)
		);
		expect(await EventBoostModel.findOne().lean()).toMatchObject({
			strength: 100,
			text: "+100% XP",
		});
	});

	test("the last run of a frozen season closes its goal", async () => {
		await withGoal();
		const p = await player({ healing: 3000, kills: 300, roundsWon: 30 });
		await SeasonModel.updateOne({ number: 1 }, { $set: { status: "frozen" } });
		await SeasonPlayerModel.updateOne(
			{ season: 1, steamId: p.steamId },
			{ $set: { "stats.timePlayed": 2 * HOUR } }
		);
		const run = await runSeasonGoals(DEC_2026);
		expect(run.reached.filter((r) => r.startsWith("Season 1"))).toHaveLength(5);
		expect(await chestsOf(p)).toBe(4);
		const goal = await SeasonGoalModel.findOne({ season: 1 }).lean();
		expect(goal?.closedAt).toEqual(DEC_2026);
	});
});

test("a player whose chest fails does not keep back the others (#4065)", async () => {
	await withGoal();
	const stats = { healing: 750, kills: 75, roundsWon: 8, timePlayed: 2 * HOUR };
	const [a, broken, c] = [
		await player(stats),
		await player(stats),
		await player({ kills: 1, timePlayed: 2 * HOUR }),
	];
	await SeasonModel.updateOne({ number: 1 }, { $set: { status: "frozen" } });
	const insertMany = SeasonGoalRewardModel.insertMany.bind(
		SeasonGoalRewardModel
	) as unknown as (
		rows: { userId: unknown }[],
		options: unknown
	) => Promise<unknown>;
	const armed = spyOn(SeasonGoalRewardModel, "insertMany").mockImplementation(((
		rows: { userId: unknown }[],
		options: unknown
	) =>
		rows.some(({ userId }) => String(userId) === String(broken.userId))
			? Promise.reject(new Error("no chest"))
			: insertMany(rows, options)) as never);
	const closed = async () =>
		(await SeasonGoalModel.findOne({ season: 1 }).lean())?.closedAt ?? null;
	try {
		await expect(runSeasonGoals(DEC_2026)).rejects.toThrow(
			"1 season community goals were not paid in full"
		);
	} finally {
		armed.mockRestore();
	}
	// 50%: the Uncommon and the Rare chest.
	expect(await Promise.all([a, broken, c].map(chestsOf))).toEqual([2, 0, 2]);
	expect(await closed()).toBeNull();

	expect((await runSeasonGoals(DEC_2026)).chests).toBe(2);
	expect(await Promise.all([a, broken, c].map(chestsOf))).toEqual([2, 2, 2]);
	expect(await closed()).toEqual(DEC_2026);
});

describe("the page", () => {
	test("shows nothing before there is a goal", async () => {
		expect(await seasonGoalView(null, NOV_2026)).toBeNull();
	});

	test("the meter, the top players and your part", async () => {
		await withGoal();
		const [a, b] = await Promise.all([
			player({
				healing: 1500,
				kills: 150,
				roundsWon: 15,
				timePlayed: 3 * HOUR,
			}),
			player({ kills: 30, timePlayed: HOUR }),
		]);
		await runSeasonGoals(NOV_2026);
		clearCache("seasons:");
		const out = await seasonGoalView(null, NOV_2026);
		expect(out).toMatchObject({ boostActiveUntil: null, you: null });
		expect(out?.percent).toBeCloseTo(53.3, 1);
		expect(out?.tracks.map((t) => [t.id, t.current, t.goal])).toEqual([
			["kills", 180, 300],
			["rounds", 15, 30],
			["healing", 1500, 3000],
		]);
		expect(out?.top.map((t) => [t.href, t.amount])).toEqual([
			[`/u/${a.steamId}`, 5000],
			[`/u/${b.steamId}`, 333],
		]);
		const mine = await seasonGoalView(String(a.userId), NOV_2026);
		expect(mine?.you).toEqual({ contributed: true, hours: 3, qualifies: true });
		expect(
			mine?.milestones.filter((m) => m.paidToYou).map((m) => m.percent)
		).toEqual([20, 40]);
		const other = await seasonGoalView(String(b.userId), NOV_2026);
		expect(other?.you).toMatchObject({ contributed: true, qualifies: false });
	});
});
