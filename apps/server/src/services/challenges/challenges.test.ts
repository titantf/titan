// Integration tests against the local replica set (throwaway database).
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
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeRequirementModel,
	ChallengeSetModel,
	CommunityChallengeContributionModel,
	CommunityChallengeModel,
	CommunityChallengeWeekModel,
	InventoryItemModel,
	MAX_ACTIVE_CHALLENGES,
	mongoose,
	NotificationModel,
	StoreItemModel,
	UserChallengeModel,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { acceptSet, disableSet, redeemEventCode } from "./activation";
import {
	completeCommunityChallenge,
	refreshCommunityChallenge,
} from "./community";
import { ChallengeError } from "./errors";
import { buildHub } from "./hub";
import { challengeLeaderboard, setLeaderboard } from "./leaderboards";
import { nextWednesday, rewardLabel, setBonus, setBuckets } from "./rules";

const DB_URL = SERVER_TEST_DB_URL;
const HOUR = 3_600_000;

setDefaultTimeout(60_000);

const newUser = (n = 0) => ({
	steamId: String(76_561_198_000_000_000n + BigInt(n)),
	userId: new mongoose.Types.ObjectId(),
});

async function makeSet(
	options: {
		challenges?: number;
		code?: string;
		expiresAt?: Date | null;
		uses?: number;
	} = {}
) {
	const category = await ChallengeCategoryModel.create({ name: "General" });
	const set = await ChallengeSetModel.create({
		categoryId: category._id,
		code: options.code ?? "",
		enabled: true,
		expiresAt: options.expiresAt ?? null,
		name: `Set ${new mongoose.Types.ObjectId().toHexString()}`,
		unlockAt: new Date(Date.now() - HOUR),
		uses: options.uses ?? 0,
		usesRemaining: options.uses ?? 0,
	});
	const challenges = await ChallengeModel.insertMany(
		Array.from({ length: options.challenges ?? 3 }, (_, i) => ({
			name: `Challenge ${i}`,
			points: 10,
			setId: set._id,
			unlockAt: new Date(Date.now() - HOUR),
		}))
	);
	return { category, challenges, set };
}

async function expectCode(promise: Promise<unknown>, code: string) {
	try {
		await promise;
	} catch (error) {
		expect(error).toBeInstanceOf(ChallengeError);
		expect((error as ChallengeError).code).toBe(code as never);
		return;
	}
	throw new Error(`expected ${code}`);
}

beforeAll(async () => {
	await mongoose.connect(DB_URL);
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
});

describe("rules", () => {
	test("set bonus labels follow legacy", () => {
		expect(setBonus(0, 2, 5, 1)).toEqual({
			completed: 1,
			label: "ALL 5",
			target: 5,
		});
		expect(setBonus(3, 2, 5, 0)).toEqual({
			completed: 0,
			label: "any 3",
			target: 3,
		});
		expect(setBonus(5, 2, 5, 0)?.label).toBe("ALL 5");
		expect(setBonus(1, 2, 5, 0)).toBeNull();
		expect(setBonus(-1, 2, 5, 0)).toBeNull();
		expect(setBonus(0, 0, 5, 0)).toBeNull();
	});

	test("reward labels pluralise except 2302/3226", () => {
		expect(
			rewardLabel({
				name: "Reanimator",
				quality: "Rare",
				quantity: 10,
				type: "Consumable",
			})
		).toBe("10 Rare Reanimators");
		expect(
			rewardLabel({
				name: "Mystery Box",
				quality: "Epic",
				quantity: 2,
				type: "Chest",
			})
		).toBe("2 Epic Mystery Boxes");
		expect(
			rewardLabel({
				legacyItemId: 2302,
				name: "XP",
				quality: "Common",
				quantity: 25_000,
				type: "Display",
			})
		).toBe("25,000 XP");
		expect(
			rewardLabel({
				name: "#ff0000Hat''s",
				quality: "Epic",
				quantity: 1,
				type: "Trail",
			})
		).toBe("Epic Hat's");
	});

	test("buckets", () => {
		const now = new Date();
		const live = {
			code: "",
			enabled: true,
			expiresAt: null,
			unlockAt: new Date(0),
		};
		expect(setBuckets(live, [], now)).toEqual(["available"]);
		expect(setBuckets({ ...live, code: "X" }, [], now)).toEqual([]);
		expect(setBuckets({ ...live, eventId: "e" }, [], now)).toEqual([]);
		expect(setBuckets(live, ["active", "completed"], now)).toEqual(["active"]);
		expect(setBuckets(live, ["completed", "completed"], now)).toEqual([
			"completed",
		]);
		// One of four done, and no rows for the other three yet (#1482).
		expect(setBuckets(live, ["completed"], now, 4)).toEqual(["active"]);
		expect(setBuckets(live, ["completed"], now, 1)).toEqual(["completed"]);
		expect(
			setBuckets({ ...live, enabled: false }, ["completed"], now, 4)
		).toEqual(["completed"]);
		expect(setBuckets(live, ["disabled", "completed"], now)).toEqual([
			"disabled",
		]);
		expect(
			setBuckets(
				{ ...live, expiresAt: new Date(now.getTime() - 1) },
				["active"],
				now
			)
		).toEqual(["expired"]);
	});

	test("next wednesday (00:00 UTC)", () => {
		// 2026-10-21 is a Wednesday → next is the 28th, 00:00 UTC.
		expect(nextWednesday(new Date("2026-10-21T12:00:00Z")).toISOString()).toBe(
			"2026-10-28T00:00:00.000Z"
		);
		expect(nextWednesday(new Date("2026-10-22T12:00:00Z")).toISOString()).toBe(
			"2026-10-28T00:00:00.000Z"
		);
		// Tuesday 17:00 UTC is 7 hours before Wednesday: a week that short is
		// skipped, so the week runs to the Wednesday after (4 November).
		expect(nextWednesday(new Date("2026-10-27T17:00:00Z")).toISOString()).toBe(
			"2026-11-04T00:00:00.000Z"
		);
	});
});

describe("accept / disable", () => {
	test("accept, disable keeps progress, re-enable", async () => {
		const user = newUser();
		const { set } = await makeSet({ challenges: 3 });
		const accepted = await acceptSet(user, set._id);
		expect(accepted.status).toBe("accepted");
		expect(accepted.activeCount).toBe(3);
		await expectCode(acceptSet(user, set._id), "ALREADY_ACCEPTED");

		await UserChallengeModel.updateMany(
			{ userId: user.userId },
			{ $set: { progress: 4 } }
		);
		const disabled = await disableSet(user, set._id);
		expect(disabled.activeCount).toBe(0);
		await expectCode(disableSet(user, set._id), "ALREADY_DISABLED");

		const again = await acceptSet(user, set._id);
		expect(again.status).toBe("reenabled");
		const rows = await UserChallengeModel.find({ userId: user.userId }).lean();
		expect(rows.every((r) => r.progress === 4 && r.status === "active")).toBe(
			true
		);
	});

	test("code-gated and expired sets cannot be accepted by id", async () => {
		const user = newUser();
		const coded = await makeSet({ code: "SECRET" });
		await expectCode(acceptSet(user, coded.set._id), "SET_UNAVAILABLE");
		const expired = await makeSet({ expiresAt: new Date(Date.now() - 1000) });
		await expectCode(acceptSet(user, expired.set._id), "SET_UNAVAILABLE");
	});

	test("prerequisites must be fully completed", async () => {
		const user = newUser();
		const first = await makeSet({ challenges: 2 });
		const second = await makeSet({ challenges: 1 });
		await ChallengeRequirementModel.create({
			requiredSetId: first.set._id,
			setId: second.set._id,
		});
		await expectCode(acceptSet(user, second.set._id), "REQUIREMENTS_UNMET");
		await acceptSet(user, first.set._id);
		await UserChallengeModel.updateMany(
			{ setId: first.set._id, userId: user.userId },
			{ $set: { status: "completed" } }
		);
		const hub = await buildHub(user.userId);
		const hubSet = hub.categories
			.flatMap((c) => c.sets)
			.find((s) => s.id === String(second.set._id));
		expect(hubSet?.lockedBy).toEqual([]);
		expect((await acceptSet(user, second.set._id)).status).toBe("accepted");
	});

	test("active cap of 60 holds under concurrent accepts", async () => {
		const user = newUser();
		const big = await makeSet({ challenges: MAX_ACTIVE_CHALLENGES - 5 });
		await acceptSet(user, big.set._id);
		const candidates = await Promise.all(
			Array.from({ length: 6 }, () => makeSet({ challenges: 5 }))
		);
		const results = await Promise.allSettled(
			candidates.map((c) => acceptSet(user, c.set._id))
		);
		const ok = results.filter((r) => r.status === "fulfilled");
		expect(ok.length).toBe(1);
		for (const r of results) {
			if (r.status === "rejected") {
				expect((r.reason as ChallengeError).code).toBe("LIMIT_EXCEEDED");
			}
		}
		expect(
			await UserChallengeModel.countDocuments({
				status: "active",
				userId: user.userId,
			})
		).toBe(MAX_ACTIVE_CHALLENGES);
	});
});

describe("event codes", () => {
	test("legacy outcomes", async () => {
		const user = newUser();
		await expectCode(redeemEventCode(user, "  "), "CODE_MISSING");
		await expectCode(redeemEventCode(user, "NOPE"), "CODE_NOT_FOUND");
		await makeSet({ code: "FUNEVENT" });
		const result = await redeemEventCode(user, "fun event");
		expect(result.status).toBe("redeemed");
		await expectCode(redeemEventCode(user, "FUNEVENT"), "ALREADY_UNLOCKED");
		await makeSet({ code: "OLD", expiresAt: new Date(Date.now() - 1000) });
		await expectCode(redeemEventCode(user, "OLD"), "CODE_EXPIRED");
	});

	test("a code with 1 use left is redeemed exactly once under concurrency", async () => {
		const { set } = await makeSet({ code: "ONCE", uses: 1 });
		const users = Array.from({ length: 10 }, (_, i) => newUser(i + 1));
		const results = await Promise.allSettled(
			users.map((u) => redeemEventCode(u, "ONCE"))
		);
		const ok = results.filter((r) => r.status === "fulfilled");
		expect(ok.length).toBe(1);
		const after = await ChallengeSetModel.findById(set._id).lean();
		expect(after?.usesRemaining).toBe(0);
		const owners = await UserChallengeModel.distinct("userId", {
			setId: set._id,
		});
		expect(owners.length).toBe(1);
	});

	test("double-click redeem by the same user grants once", async () => {
		const { set } = await makeSet({ code: "TWICE", uses: 5 });
		const user = newUser();
		const results = await Promise.allSettled(
			Array.from({ length: 5 }, () => redeemEventCode(user, "TWICE"))
		);
		expect(results.filter((r) => r.status === "fulfilled").length).toBe(1);
		const after = await ChallengeSetModel.findById(set._id).lean();
		expect(after?.usesRemaining).toBe(4);
	});
});

describe("community challenge jobs", () => {
	test("refresh is idempotent and completion rewards once", async () => {
		await CommunityChallengeModel.insertMany([
			{ name: "Kill 10,000 robots", points: 100 },
			{ name: "Win 500 waves", points: 50 },
		]);
		const chest = await StoreItemModel.create({
			legacyId: 2518,
			name: "Legendary Chest",
			quality: "Legendary",
			type: "Chest",
		});
		const [first, second] = await Promise.all([
			refreshCommunityChallenge(),
			refreshCommunityChallenge(),
		]);
		expect([first.created, second.created].filter(Boolean).length).toBe(1);
		expect(await CommunityChallengeWeekModel.countDocuments()).toBe(1);
		expect((await refreshCommunityChallenge()).created).toBe(false);

		const week = await CommunityChallengeWeekModel.findOne().lean();
		if (!week) {
			throw new Error("no week");
		}
		// New weeks pay by place (community-payout.test.ts); this one is run as
		// a week from before that: one chest each, whatever the account.
		expect(week.rewardsByPlace).toBe(true);
		const a = newUser(1);
		const b = newUser(2);
		await CommunityChallengeContributionModel.insertMany([
			{ points: 10, steamId: a.steamId, userId: a.userId, weekId: week._id },
			{ points: 5, steamId: b.steamId, userId: b.userId, weekId: week._id },
		]);
		expect((await completeCommunityChallenge()).completed).toBe(false);
		await CommunityChallengeWeekModel.updateOne(
			{ _id: week._id },
			{ $set: { progress: week.goal, rewardsByPlace: false } }
		);

		const runs = await Promise.allSettled([
			completeCommunityChallenge(),
			completeCommunityChallenge(),
			completeCommunityChallenge(),
		]);
		const completed = runs.filter(
			(r) => r.status === "fulfilled" && r.value.completed
		);
		expect(completed.length).toBe(1);
		expect(await InventoryItemModel.countDocuments({ itemId: chest._id })).toBe(
			2
		);
		expect(
			await NotificationModel.countDocuments({
				type: "challenges.community.reward",
			})
		).toBe(2);
		const done = await CommunityChallengeWeekModel.findById(week._id).lean();
		expect(done?.status).toBe("completed");
	});
});

describe("leaderboards", () => {
	test("challenge rows are ordered in the database before the row cap", async () => {
		const { challenges, set } = await makeSet({ challenges: 1 });
		const [challenge] = challenges;
		if (!challenge) {
			throw new Error("no challenge");
		}
		const base = Date.now() - 10 * HOUR;
		// Inserted so that natural order puts the "best" rows last.
		const rows = Array.from({ length: 8 }, (_, i) => {
			const u = newUser(500 + i);
			const completed = i >= 5; // the last 3 inserted are completed
			return {
				challengeId: challenge._id,
				completedAt: completed ? new Date(base + (10 - i) * HOUR) : null,
				pinned: false,
				progress: completed ? 10 : i,
				receivedAt: new Date(base),
				setId: set._id,
				status: completed ? "completed" : "active",
				steamId: u.steamId,
				userId: u.userId,
			};
		});
		await UserChallengeModel.insertMany(rows);
		const board = await challengeLeaderboard(challenge._id, { limit: 3 });
		expect(board.participants).toBe(8);
		expect(board.rows).toHaveLength(3);
		// status desc (completed before active), then completed asc.
		expect(board.rows.map((r) => r.status)).toEqual([
			"completed",
			"completed",
			"completed",
		]);
		const done = board.rows.map((r) => r.completedAt ?? "");
		expect([...done].sort()).toEqual(done);
	});

	test("set rows are ordered in the database before the row cap", async () => {
		const { challenges, set } = await makeSet({ challenges: 2 });
		const now = Date.now();
		const docs = Array.from({ length: 6 }, (_, i) => {
			const u = newUser(600 + i);
			// i < 3: nothing completed; i >= 3: one of two completed.
			return challenges.map((ch, j) => ({
				challengeId: ch._id,
				progress: 0,
				receivedAt: new Date(now - (i + 1) * HOUR),
				setId: set._id,
				status: i >= 3 && j === 0 ? "completed" : "active",
				steamId: u.steamId,
				userId: u.userId,
			}));
		}).flat();
		await UserChallengeModel.insertMany(docs);
		const board = await setLeaderboard(set._id, { limit: 3 });
		expect(board.participants).toBe(6);
		expect(board.rows.map((r) => r.completed)).toEqual([1, 1, 1]);
		// Ties broken by start time ascending.
		const started = board.rows.map((r) => r.receivedAt);
		expect([...started].sort()).toEqual(started);
	});

	test("an any-N-of-M set row is completed at its requirement", async () => {
		const { challenges, set } = await makeSet({ challenges: 4 });
		await ChallengeSetModel.updateOne(
			{ _id: set._id },
			{ rewardRequirement: 3 }
		);
		const u = newUser(700);
		await UserChallengeModel.insertMany(
			challenges.map((ch, j) => ({
				challengeId: ch._id,
				progress: 0,
				receivedAt: new Date(),
				setId: set._id,
				status: j < 3 ? "completed" : "active",
				steamId: u.steamId,
				userId: u.userId,
			}))
		);
		const board = await setLeaderboard(set._id);
		expect(board.rows).toHaveLength(1);
		expect(board.rows[0]?.completed).toBe(3);
		expect(board.rows[0]?.total).toBe(4);
		expect(board.rows[0]?.status).toBe("completed");
	});
});
