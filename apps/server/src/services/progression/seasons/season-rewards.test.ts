// Season top 100 rewards (#753, ./rewards.ts): paid once by final place at
// the freeze, never for a running season, skipped for banned and deleted
// accounts, ties paid alike.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { SEASON_REWARD_TIERS } from "@hype/contracts/season-rewards";
import {
	InventoryItemModel,
	LedgerEntryModel,
	type mongoose,
	NotificationModel,
	PostModel,
	ProfileModel,
	SeasonModel,
	SeasonPlayerModel,
	SeasonRewardModel,
	StoreItemModel,
	UserModel,
	XpDayModel,
	XpEntryModel,
} from "@hype/db";

import { failOnCall } from "../../market/testing/failpoint";
import { FREEZE_GRACE_MS, runSeasonRollover } from "./freeze";
import { seasonPayouts, seasonRanksOf } from "./payouts";
import { paySeasonRewards } from "./rewards";
import {
	give,
	makePlayer,
	NOV_2026,
	S1_END,
	setupSeasonsDatabase,
} from "./seasons.fixtures";

setupSeasonsDatabase();

const AFTER_END = new Date(S1_END.getTime() + FREEZE_GRACE_MS);
const CHESTS = [
	{ legacyId: 2518, name: "Legendary Chest", quality: "legendary" },
	{ legacyId: 2517, name: "Epic Chest", quality: "epic" },
	{ legacyId: 2516, name: "Rare Chest", quality: "rare" },
	{ legacyId: 2515, name: "Uncommon Chest", quality: "uncommon" },
];

const MISSING_CHEST = /2518/;

interface Player {
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

/** A player with an account (makePlayer only writes the profile). */
async function account(user: Record<string, unknown> = {}): Promise<Player> {
	const p = await makePlayer();
	await UserModel.create({
		_id: p.userId,
		email: `${p.steamId}@steam.invalid`,
		name: `user-${p.steamId}`,
		steamId: p.steamId,
		...user,
	});
	return p;
}

const gemsOf = async (p: Player) =>
	(await ProfileModel.findOne({ userId: p.userId }).lean())?.gems ?? 0;
const creditsOf = async (p: Player) =>
	(await ProfileModel.findOne({ userId: p.userId }).lean())?.credits ?? 0;
async function chestsOf(p: Player, legacyId: number) {
	const item = await StoreItemModel.findOne({ legacyId }).lean();
	return await InventoryItemModel.countDocuments({
		itemId: item?._id,
		userId: p.userId,
	});
}

const tier = (rank: number) =>
	SEASON_REWARD_TIERS.find((t) => rank >= t.from && rank <= t.to);

describe("season rewards", () => {
	beforeAll(async () => {
		await Promise.all(
			[SeasonRewardModel, UserModel, InventoryItemModel].map((m) => m.init())
		);
	});

	beforeEach(async () => {
		await Promise.all([
			UserModel.deleteMany({}),
			StoreItemModel.deleteMany({}),
			InventoryItemModel.deleteMany({}),
			NotificationModel.deleteMany({}),
			PostModel.deleteMany({}),
		]);
		await StoreItemModel.create(CHESTS.map((c) => ({ ...c, type: "chest" })));
	});

	test("a season that has not finished pays nothing", async () => {
		const a = await account();
		await give(a, 5000);
		expect(await paySeasonRewards(1, { now: NOV_2026 })).toBeNull();
		// Ended, but inside the grace: still active, still unpaid.
		const early = await runSeasonRollover(new Date(S1_END.getTime() + 60_000));
		expect(early.paid).toEqual([]);
		expect(await SeasonRewardModel.countDocuments({})).toBe(0);
		expect(await LedgerEntryModel.countDocuments({})).toBe(0);
		expect(await gemsOf(a)).toBe(0);
	});

	test("each place is paid its tier once, also when the job runs again", async () => {
		const [a, b, c] = [await account(), await account(), await account()];
		await give(a, 9000);
		await give(b, 5000);
		await give(c, 1000);

		const run = await runSeasonRollover(AFTER_END);
		expect(run.paid).toEqual([{ paid: 3, season: 1, skipped: 0 }]);
		expect(await gemsOf(a)).toBe(10_000);
		expect(await chestsOf(a, 2518)).toBe(5);
		expect(await gemsOf(b)).toBe(6000);
		expect(await chestsOf(b, 2518)).toBe(4);
		expect(await gemsOf(c)).toBe(4000);
		expect(await chestsOf(c, 2518)).toBe(3);
		const season = await SeasonModel.findOne({ number: 1 }).lean();
		expect(season?.rewardsPaidAt).toEqual(AFTER_END);

		// Again: the job, a direct call, and a run that lost its "paid" mark.
		await runSeasonRollover(new Date(AFTER_END.getTime() + 300_000));
		expect(await paySeasonRewards(1, { now: AFTER_END })).toBeNull();
		await SeasonModel.updateOne(
			{ number: 1 },
			{ $unset: { rewardsPaidAt: 1 } }
		);
		expect(await paySeasonRewards(1, { now: AFTER_END })).toEqual({
			paid: 0,
			season: 1,
			skipped: 0,
		});
		expect(await gemsOf(a)).toBe(10_000);
		expect(await chestsOf(a, 2518)).toBe(5);
		expect(await SeasonRewardModel.countDocuments({})).toBe(3);
		expect(
			await LedgerEntryModel.countDocuments({ reason: "season.reward" })
		).toBe(3);
		expect(
			await NotificationModel.countDocuments({ type: "season.reward" })
		).toBe(3);
		// One feed post, naming the top 3.
		const posts = await PostModel.find({ kind: "season_top" }).lean();
		expect(posts).toHaveLength(1);
		const [post] = posts;
		const { top } = (post?.payload ?? { top: [] }) as {
			top: { rank: number }[];
		};
		expect(top.map((t) => t.rank)).toEqual([1, 2, 3]);
		// And one of each of them.
		expect(await PostModel.countDocuments({ kind: "season_place" })).toBe(3);

		// The reads: a's rank badge and the admin list.
		const ranks = await seasonRanksOf(a.steamId);
		expect(ranks).toHaveLength(1);
		expect(ranks[0]).toMatchObject({
			rank: 1,
			reward: { chests: { count: 5, tier: "legendary" }, gems: 10_000 },
			season: { name: "Season 1", number: 1 },
		});
		const admin = await seasonPayouts(1);
		expect(admin?.totals).toEqual({
			chests: 12,
			creditsCents: 0,
			gems: 20_000,
			paid: 3,
			xp: 0,
		});
		expect(admin?.items.map((i) => i.rank)).toEqual([1, 2, 3]);
	});

	test("tied players share the place and its tier", async () => {
		const [a, b, c, d] = [
			await account(),
			await account(),
			await account(),
			await account(),
		];
		await give(a, 7000);
		await give(b, 7000);
		await give(c, 4000);
		await give(d, 4000);
		await runSeasonRollover(AFTER_END);

		const rows = await SeasonRewardModel.find({}).sort({ rank: 1 }).lean();
		expect(rows.map((r) => r.rank)).toEqual([1, 1, 3, 3]);
		expect(await gemsOf(a)).toBe(10_000);
		expect(await gemsOf(b)).toBe(10_000);
		expect(await gemsOf(c)).toBe(4000);
		expect(await gemsOf(d)).toBe(4000);
	});

	test("fewer than 100 players: every player is paid by place", async () => {
		const players: Player[] = [];
		for (let i = 0; i < 12; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: distinct XP in order
			const p = await account();
			await give(p, 10_000 - i * 100);
			players.push(p);
		}
		// No XP this season: not on the board, not paid.
		const idle = await account();

		const run = await runSeasonRollover(AFTER_END);
		expect(run.paid).toEqual([{ paid: 12, season: 1, skipped: 0 }]);
		for (const [i, p] of players.entries()) {
			const t = tier(i + 1);
			// biome-ignore lint/performance/noAwaitInLoops: small fixed list
			expect(await gemsOf(p)).toBe(t?.gems ?? -1);
			expect(await creditsOf(p)).toBe(t?.creditsCents ?? -1);
		}
		// #11: credits, career XP and 2 Epic chests; the XP is no season XP.
		const eleventh = players[10] as Player;
		expect(await chestsOf(eleventh, 2517)).toBe(2);
		const profile = await ProfileModel.findOne({
			userId: eleventh.userId,
		}).lean();
		expect(profile?.score).toBe(tier(11)?.xp ?? -1);
		expect(
			await XpEntryModel.countDocuments({
				reason: "season.reward",
				userId: eleventh.userId,
			})
		).toBe(1);
		// On the day row as XP, but not as XP earned in game.
		const days = await XpDayModel.find({ steamId: eleventh.steamId }).lean();
		expect(days.map((d) => [d.xp, d.gameXp])).toEqual([
			[tier(11)?.xp ?? -1, 0],
		]);
		const seasonXp = await SeasonPlayerModel.find({
			userId: eleventh.userId,
		}).lean();
		expect(seasonXp.map((r) => [r.season, r.xp])).toEqual([[1, 9000]]);
		expect(await gemsOf(idle)).toBe(0);
		expect(await SeasonRewardModel.countDocuments({})).toBe(12);
	});

	test("banned and deleted accounts are skipped and keep their place", async () => {
		const banned = await account({ banned: true });
		const lapsed = await account({
			banExpires: new Date(S1_END.getTime() - 86_400_000),
			banned: true,
		});
		const deleted = await makePlayer(); // profile, no account
		const fine = await account();
		await give(banned, 9000);
		await give(deleted, 8000);
		await give(lapsed, 7000);
		await give(fine, 6000);

		const run = await runSeasonRollover(AFTER_END);
		expect(run.paid).toEqual([{ paid: 2, season: 1, skipped: 2 }]);
		const rows = await SeasonRewardModel.find({}).sort({ rank: 1 }).lean();
		expect(rows.map((r) => [r.rank, r.status, r.skip ?? null])).toEqual([
			[1, "skipped", "banned"],
			[2, "skipped", "deleted"],
			[3, "paid", null],
			[4, "paid", null],
		]);
		expect(await gemsOf(banned)).toBe(0);
		expect(await chestsOf(banned, 2518)).toBe(0);
		// Places are not moved up: #3 is paid as #3.
		expect(await gemsOf(lapsed)).toBe(4000);
		expect(await gemsOf(fine)).toBe(2000);
		expect(
			await LedgerEntryModel.countDocuments({ userId: banned.userId })
		).toBe(0);
		expect(await seasonRanksOf(banned.steamId)).toEqual([]);
	});

	test("a place whose reward fails does not keep back the ones after it (#4065)", async () => {
		const [a, b, c] = [await account(), await account(), await account()];
		await give(a, 9000);
		await give(b, 5000);
		await give(c, 1000);
		const armed = failOnCall(SeasonRewardModel, "create");
		try {
			await expect(runSeasonRollover(AFTER_END)).rejects.toThrow(
				"1 players did not get their reward for season 1"
			);
		} finally {
			armed.restore();
		}
		expect(await Promise.all([a, b, c].map(gemsOf))).toEqual([0, 6000, 4000]);
		// Not finished: no mark and no feed post without the winner.
		const season = () => SeasonModel.findOne({ number: 1 }).lean();
		expect((await season())?.rewardsPaidAt ?? null).toBeNull();
		expect(await PostModel.countDocuments({ kind: "season_top" })).toBe(0);

		const next = await runSeasonRollover(AFTER_END);
		expect(next.paid).toEqual([{ paid: 1, season: 1, skipped: 0 }]);
		expect(await Promise.all([a, b, c].map(gemsOf))).toEqual([
			10_000, 6000, 4000,
		]);
		expect((await season())?.rewardsPaidAt).toEqual(AFTER_END);
		expect(await PostModel.countDocuments({ kind: "season_top" })).toBe(1);
	});

	test("a missing chest item stops the payout before anyone is paid half", async () => {
		await StoreItemModel.deleteMany({ legacyId: 2518 });
		const a = await account();
		await give(a, 5000);
		await expect(runSeasonRollover(AFTER_END)).rejects.toThrow(MISSING_CHEST);
		expect(await gemsOf(a)).toBe(0);
		expect(await SeasonRewardModel.countDocuments({})).toBe(0);
		// The next run, with the item back, pays.
		await StoreItemModel.create({ ...CHESTS[0], type: "chest" });
		await runSeasonRollover(new Date(AFTER_END.getTime() + 300_000));
		expect(await gemsOf(a)).toBe(10_000);
	});
});
