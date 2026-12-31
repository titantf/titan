// Community contract rewards by place (#1406), against the local replica set
// (throwaway database): every tier edge, ties, late points and late helpers,
// a double and a parallel run, and who is left out.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	CommunityChallengeContributionModel,
	CommunityChallengeModel,
	CommunityChallengeWeekModel,
	CommunityRewardModel,
	GameCommunityDeltaModel,
	InventoryItemModel,
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	StoreItemModel,
	UserModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { clearCache } from "../stats/cache";
import { communityPartOf, completeCommunityChallenge } from "./community";
import {
	COMMUNITY_PAYOUT_GRACE_MS,
	settleCommunityWeeks,
} from "./community-payout";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const GOAL = 1000;

setDefaultTimeout(60_000);

type Id = mongoose.Types.ObjectId;

interface Helper {
	points: number;
	steamId: string;
	userId: Id;
}

interface HelperOptions {
	/** Extra fields of the account, or null for no account at all. */
	account?: Record<string, unknown> | null;
	/** The goal's Legendary chest was paid when the goal was met. */
	goalChest?: boolean;
	points: number;
}

let nextSteam = 76_561_198_100_000_000n;

async function addHelpers(
	weekId: Id,
	options: HelperOptions[]
): Promise<Helper[]> {
	const helpers = options.map(({ points }) => {
		nextSteam += 1n;
		return {
			points,
			steamId: String(nextSteam),
			userId: new mongoose.Types.ObjectId(),
		};
	});
	const withAccount = helpers.flatMap((h, i) => {
		const account = options[i]?.account;
		return account === null ? [] : [{ ...h, account: account ?? {} }];
	});
	await UserModel.insertMany(
		withAccount.map(({ account, steamId, userId }) => ({
			_id: userId,
			email: `${steamId}@steam.invalid`,
			name: `user-${steamId}`,
			steamId,
			...account,
		}))
	);
	await ProfileModel.insertMany(
		withAccount.map(({ steamId, userId }) => ({
			name: `user-${steamId}`,
			steamId,
			userId,
		}))
	);
	await CommunityChallengeContributionModel.insertMany(
		helpers.map((h, i) => ({
			points: h.points,
			rewardedAt: options[i]?.goalChest ? new Date() : null,
			steamId: h.steamId,
			userId: h.userId,
			weekId,
		}))
	);
	return helpers;
}

/** A week that ended an hour ago, its goal met unless the patch says so. */
async function endedWeek(patch: Record<string, unknown> = {}): Promise<Id> {
	const challenge = await CommunityChallengeModel.create({
		name: "Damage Tanks",
		points: GOAL,
	});
	const now = Date.now();
	const week = await CommunityChallengeWeekModel.create({
		challengeId: challenge._id,
		completedAt: new Date(now - DAY),
		expiresAt: new Date(now - HOUR),
		goal: GOAL,
		progress: GOAL,
		rewardsByPlace: true,
		startedAt: new Date(now - 7 * DAY),
		status: "completed",
		week: 327,
		...patch,
	});
	return week._id;
}

/** What a player got: chests by tier and gems. */
async function got(h: Helper) {
	const items = await StoreItemModel.find({}, { legacyId: 1 }).lean();
	const count = (legacyId: number) =>
		InventoryItemModel.countDocuments({
			itemId: items.find((i) => i.legacyId === legacyId)?._id,
			userId: h.userId,
		});
	const [epic, legendary, rare, profile] = await Promise.all([
		count(2517),
		count(2518),
		count(2516),
		ProfileModel.findOne({ userId: h.userId }).lean(),
	]);
	return { epic, gems: profile?.gems ?? 0, legendary, rare };
}

const NOTHING = { epic: 0, gems: 0, legendary: 0, rare: 0 };

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await Promise.all(
		Object.values(mongoose.models).map((m) =>
			m.createCollection().then(() => m.syncIndexes())
		)
	);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await Promise.all(
		// Through the driver: an append-only model refuses a Mongoose deleteMany.
		Object.values(mongoose.models).map((m) => m.collection.deleteMany({}))
	);
	clearCache("seasons:");
	await StoreItemModel.create([
		{ legacyId: 2516, name: "Rare Chest", quality: "rare", type: "chest" },
		{ legacyId: 2517, name: "Epic Chest", quality: "epic", type: "chest" },
		{
			legacyId: 2518,
			name: "Legendary Chest",
			quality: "legendary",
			type: "chest",
		},
	]);
});

describe("community contract rewards by place", () => {
	test("both sides of every tier edge, and the goal's chest is not paid again", async () => {
		const weekId = await endedWeek();
		const helpers = await addHelpers(
			weekId,
			Array.from({ length: 102 }, (_, i) => ({
				goalChest: true,
				points: 1000 - i,
			}))
		);
		expect(await settleCommunityWeeks()).toEqual([
			{ paid: 100, state: "paid", week: 327 },
		]);
		const place = async (rank: number) => {
			const helper = helpers[rank - 1];
			return helper ? await got(helper) : null;
		};
		// One Legendary chest less than the tier: it came with the goal.
		const top = { epic: 0, gems: 1000, legendary: 2, rare: 0 };
		expect(await place(1)).toEqual(top);
		expect(await place(3)).toEqual(top);
		const second = { epic: 0, gems: 400, legendary: 1, rare: 0 };
		expect(await place(4)).toEqual(second);
		expect(await place(10)).toEqual(second);
		const third = { epic: 0, gems: 150, legendary: 1, rare: 0 };
		expect(await place(11)).toEqual(third);
		expect(await place(25)).toEqual(third);
		const fourth = { epic: 1, gems: 50, legendary: 0, rare: 0 };
		expect(await place(26)).toEqual(fourth);
		expect(await place(50)).toEqual(fourth);
		const fifth = { epic: 0, gems: 0, legendary: 0, rare: 1 };
		expect(await place(51)).toEqual(fifth);
		expect(await place(100)).toEqual(fifth);
		// Everyone below has had their whole reward.
		expect(await place(101)).toEqual(NOTHING);
		expect(await place(102)).toEqual(NOTHING);
		const gems = await ProfileModel.aggregate<{ total: number }>([
			{ $group: { _id: null, total: { $sum: "$gems" } } },
		]);
		expect(gems[0]?.total).toBe(9300);
	});

	test("tied players are all paid for the place they share", async () => {
		const weekId = await endedWeek();
		const helpers = await addHelpers(
			weekId,
			[90, 80, 70, 70, 60].map((points) => ({ goalChest: true, points }))
		);
		await settleCommunityWeeks();
		const gems = await Promise.all(
			helpers.map(async (h) => (await got(h)).gems)
		);
		expect(gems).toEqual([1000, 1000, 1000, 1000, 400]);
	});

	test("a second and a parallel run pay nobody twice", async () => {
		const weekId = await endedWeek();
		const helpers = await addHelpers(weekId, [
			{ goalChest: true, points: 50 },
			{ points: 40 },
		]);
		await Promise.allSettled([settleCommunityWeeks(), settleCommunityWeeks()]);
		await settleCommunityWeeks();
		// Also when the week lost its "settled" mark.
		await CommunityChallengeWeekModel.updateOne(
			{ _id: weekId },
			{ $set: { settledAt: null } }
		);
		expect(await settleCommunityWeeks()).toEqual([
			{ paid: 0, state: "paid", week: 327 },
		]);
		expect(await settleCommunityWeeks()).toEqual([]);
		expect(await Promise.all(helpers.map(got))).toEqual([
			{ epic: 0, gems: 1000, legendary: 2, rare: 0 },
			{ epic: 0, gems: 1000, legendary: 3, rare: 0 },
		]);
		expect(await CommunityRewardModel.countDocuments({ status: "paid" })).toBe(
			2
		);
		expect(
			await LedgerEntryModel.countDocuments({ reason: "community.reward" })
		).toBe(2);
		// The green gems of a place (#184) come with it, once.
		expect(await ProfileModel.countDocuments({ greengems: 15 })).toBe(2);
		expect(
			await NotificationModel.countDocuments({
				type: "challenges.community.reward",
			})
		).toBe(2);
	});

	test("who first helped after the goal was met gets the chest at the end", async () => {
		const weekId = await endedWeek();
		const helpers = await addHelpers(weekId, [
			...Array.from({ length: 100 }, () => ({ goalChest: true, points: 500 })),
			{ points: 1 },
		]);
		const late = helpers.at(-1);
		await settleCommunityWeeks();
		expect(late ? await got(late) : null).toEqual({
			epic: 0,
			gems: 0,
			legendary: 1,
			rare: 0,
		});
		const row = await CommunityChallengeContributionModel.findOne({
			steamId: late?.steamId,
		}).lean();
		expect(row?.rewardedAt).toBeInstanceOf(Date);
	});

	test("points sent late still meet the goal, and everything is paid once", async () => {
		const weekId = await endedWeek({
			completedAt: null,
			progress: GOAL - 10,
			status: "active",
		});
		const helpers = await addHelpers(weekId, [{ points: 30 }, { points: 20 }]);
		await GameCommunityDeltaModel.create({ delta: 10, weekId });
		expect(await settleCommunityWeeks()).toEqual([
			{ paid: 2, state: "paid", week: 327 },
		]);
		const week = await CommunityChallengeWeekModel.findById(weekId).lean();
		expect(week?.status).toBe("completed");
		expect(week?.progress).toBe(GOAL);
		expect(await Promise.all(helpers.map(got))).toEqual([
			{ epic: 0, gems: 1000, legendary: 3, rare: 0 },
			{ epic: 0, gems: 1000, legendary: 3, rare: 0 },
		]);
	});

	test("right after an outage the week waits for the points still to come (#5003)", async () => {
		const weekId = await endedWeek({
			completedAt: null,
			progress: GOAL - 10,
			status: "active",
		});
		await addHelpers(weekId, [{ points: 30 }]);
		expect(await settleCommunityWeeks({ upMs: 60_000 })).toEqual([]);
		// A game server sends what it kept while the API was down.
		await GameCommunityDeltaModel.create({ delta: 10, weekId });
		expect(await settleCommunityWeeks({ upMs: HOUR })).toEqual([
			{ paid: 1, state: "paid", week: 327 },
		]);
	});

	test("a missed goal pays nothing and is not looked at again", async () => {
		const weekId = await endedWeek({
			completedAt: null,
			progress: GOAL - 1,
			status: "active",
		});
		const [helper] = await addHelpers(weekId, [{ points: 30 }]);
		expect(await settleCommunityWeeks()).toEqual([
			{ paid: 0, state: "missed", week: 327 },
		]);
		expect(await settleCommunityWeeks()).toEqual([]);
		expect(helper ? await got(helper) : null).toEqual(NOTHING);
	});

	test("banned, deleted and left out accounts and zero points get nothing", async () => {
		const weekId = await endedWeek();
		const [banned, , excluded, idle, over, clean] = await addHelpers(weekId, [
			{ account: { banned: true }, points: 90 },
			{ account: null, points: 80 },
			{ account: { seasonExcluded: true }, points: 70 },
			{ points: 0 },
			// A ban that has run out does not count.
			{
				account: { banExpires: new Date(Date.now() - DAY), banned: true },
				points: 60,
			},
			{ points: 50 },
		]);
		if (!(banned && excluded && idle && over && clean)) {
			throw new Error("helpers missing");
		}
		await settleCommunityWeeks();
		expect(await Promise.all([banned, excluded, idle].map(got))).toEqual([
			NOTHING,
			NOTHING,
			NOTHING,
		]);
		// The left out account holds no place: third and fourth, not fourth and
		// fifth.
		expect((await got(over)).gems).toBe(1000);
		expect((await got(clean)).gems).toBe(400);
		const skipped = await CommunityRewardModel.find({ status: "skipped" })
			.sort({ rank: 1 })
			.lean();
		expect(skipped.map((r) => [r.rank, r.skip])).toEqual([
			[1, "banned"],
			[2, "deleted"],
		]);
		expect(await communityPartOf(String(weekId), excluded.steamId)).toEqual({
			points: 70,
			rank: null,
		});
		expect(await communityPartOf(String(weekId), clean.steamId)).toEqual({
			points: 50,
			rank: 4,
		});
	});

	test("a week from before this, and one just over, are left alone", async () => {
		const old = await endedWeek({ rewardsByPlace: false });
		await addHelpers(old, [{ goalChest: true, points: 10 }]);
		const fresh = await endedWeek({
			expiresAt: new Date(Date.now() - COMMUNITY_PAYOUT_GRACE_MS / 2),
			week: 328,
		});
		await addHelpers(fresh, [{ goalChest: true, points: 10 }]);
		expect(await settleCommunityWeeks()).toEqual([]);
		expect(await CommunityRewardModel.countDocuments()).toBe(0);
	});

	test("the goal's chest is paid when the goal is met, to who may have it", async () => {
		const weekId = await endedWeek({
			completedAt: null,
			expiresAt: new Date(Date.now() + DAY),
			status: "active",
		});
		const [clean, banned, idle] = await addHelpers(weekId, [
			{ points: 10 },
			{ account: { banned: true }, points: 20 },
			{ points: 0 },
		]);
		if (!(clean && banned && idle)) {
			throw new Error("helpers missing");
		}
		const result = await completeCommunityChallenge();
		expect(result).toEqual({ completed: true, rewarded: 1, week: 327 });
		expect(await Promise.all([clean, banned, idle].map(got))).toEqual([
			{ epic: 0, gems: 0, legendary: 1, rare: 0 },
			NOTHING,
			NOTHING,
		]);
		// The rest waits for the end of the week.
		expect(await settleCommunityWeeks()).toEqual([]);
	});
});
