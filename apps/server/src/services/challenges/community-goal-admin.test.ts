// The weekly community goal from the players of the last week, and what staff
// can set (#1284), against the local replica set (throwaway database).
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
	GameCommunityLawModel,
	GamePresenceModel,
	GameServerModel,
	mongoose,
	ServerLogModel,
	StoreItemModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { currentCommunityWeek, refreshCommunityChallenge } from "./community";
import {
	communityGoalAdmin,
	planRunningWeek,
	setOvertimeStages,
	setPoolBonus,
	setPoolGoal,
	setWeekGoal,
} from "./community-goal-admin";
import { planWeekGoal } from "./community-goal-data";

setDefaultTimeout(60_000);

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** A Wednesday 00:00 UTC, so the next week runs 7 days. */
const NOW = new Date("2026-12-23T00:00:00.000Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const STAFF = {
	id: new mongoose.Types.ObjectId(),
	name: "Staff",
	steamId: "1",
};

type Id = mongoose.Types.ObjectId;
let seq = 0;

/** This many players on one map, three days before the new week. */
async function played(serverId: Id, map: string, players: number) {
	await GamePresenceModel.insertMany(
		Array.from({ length: players }, () => {
			seq += 1;
			return {
				endedAt: ago(3 * DAY - HOUR),
				installId: "goal-test",
				lastSeenAt: ago(3 * DAY - HOUR),
				map,
				serverId,
				sessionId: `goal-test:${seq}`,
				startedAt: ago(3 * DAY),
				steamId: String(76_561_198_500_000_000n + BigInt(seq)),
			};
		})
	);
}

/**
 * One contract that counts on MvM maps. Last week 40 players were on such a
 * map, 10 of them helped, 2,000 points each: 40 x 25% x 2,000 = 20,000.
 */
async function seed(): Promise<Id> {
	const contract = await CommunityChallengeModel.create({
		name: "Kill 3K robots",
		points: 3000,
	});
	await GameCommunityLawModel.create({
		challengeId: contract._id,
		filter: {
			maps: {
				any: [{ caseSensitive: false, match: "contains", pattern: "mvm_" }],
			},
			v: 1,
		},
		module: "kill",
	});
	const [server, other] = await GameServerModel.create([
		{ address: "10.9.1.1:27015", tags: ["mvm"], trust: "official" },
		{ address: "10.9.1.2:27015", tags: ["mvm"], trust: "community" },
	]);
	if (!(server && other)) {
		throw new Error("no servers");
	}
	await played(server._id, "mvm_decoy", 40);
	await played(server._id, "koth_viaduct", 25);
	await played(other._id, "mvm_decoy", 30);
	const week = await CommunityChallengeWeekModel.create({
		challengeId: contract._id,
		expiresAt: NOW,
		goal: 3000,
		progress: 20_000,
		settledAt: NOW,
		startedAt: ago(7 * DAY),
		status: "completed",
		week: 10,
	});
	await CommunityChallengeContributionModel.insertMany(
		Array.from({ length: 10 }, (_, i) => ({
			points: 2000,
			steamId: `helper-${i}`,
			weekId: week._id,
		}))
	);
	return contract._id;
}

const running = () =>
	CommunityChallengeWeekModel.findOne({ expiresAt: { $gt: NOW } }).lean();

const setWeek = (goal: number | null) =>
	setWeekGoal({ goal, reason: "Testing" }, STAFF, NOW);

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
});

describe("a new week", () => {
	test("gets its goal from the players where the contract counts", async () => {
		const id = await seed();
		expect((await refreshCommunityChallenge(NOW)).created).toBe(true);
		const week = await running();
		expect(week).toMatchObject({
			goal: 20_000,
			goalNumbers: {
				limited: null,
				players: 40,
				playersSeen: 40,
				pointsPerHelper: 2000,
				sharePercent: 25,
				shareSource: "measured",
				weeks: [10],
			},
			goalSource: "formula",
		});
		const view = await currentCommunityWeek(NOW);
		expect(view?.goal).toBe(20_000);
		expect(view?.challengeName).toContain("20K");

		// A second look at the same week gives the same goal.
		const contract = await CommunityChallengeModel.findById(id).lean();
		if (!(contract && week)) {
			throw new Error("no week");
		}
		const again = await planWeekGoal(contract, NOW, week.expiresAt);
		expect(again.goal).toBe(20_000);
	});

	/** A week of the old site, years back: one helper, 900,000 points. */
	const longAgo = async (id: Id) => {
		const old = await CommunityChallengeWeekModel.create({
			challengeId: id,
			expiresAt: ago(800 * DAY),
			goal: 3000,
			progress: 900_000,
			settledAt: ago(800 * DAY),
			startedAt: ago(807 * DAY),
			status: "completed",
			week: 2,
		});
		await CommunityChallengeContributionModel.create({
			points: 900_000,
			steamId: "helper-old",
			weekId: old._id,
		});
	};

	test("leaves weeks from years ago out", async () => {
		await longAgo(await seed());
		await refreshCommunityChallenge(NOW);
		expect(await running()).toMatchObject({
			goal: 20_000,
			goalNumbers: { pointsPerHelper: 2000, weeks: [10] },
		});
	});

	test("starts with the contract's own number when only old weeks tell", async () => {
		const id = await seed();
		await CommunityChallengeWeekModel.deleteMany({});
		await longAgo(id);
		await refreshCommunityChallenge(NOW);
		expect(await running()).toMatchObject({ goal: 3000, goalSource: "pool" });
	});

	test("takes the fixed goal of staff", async () => {
		const id = await seed();
		const res = await setPoolGoal(
			String(id),
			{ fixedGoal: 12_345, reason: "Testing", sharePercent: 50 },
			STAFF,
			NOW
		);
		expect(res.pool[0]).toMatchObject({
			fixedGoal: 12_345,
			next: { goal: 12_345, numbers: { goal: 40_000 }, source: "fixed" },
			sharePercent: 50,
		});
		await refreshCommunityChallenge(NOW);
		expect(await running()).toMatchObject({
			goal: 12_345,
			goalSource: "fixed",
		});
		expect(await ServerLogModel.countDocuments()).toBe(1);
	});
});

describe("staff", () => {
	test("set the goal of this week and put it back, both in the audit log", async () => {
		await seed();
		await refreshCommunityChallenge(NOW);
		expect((await setWeek(50_000)).current).toMatchObject({
			goal: 50_000,
			source: "staff",
		});
		expect((await setWeek(null)).current).toMatchObject({
			goal: 20_000,
			source: "formula",
		});
		expect(await ServerLogModel.countDocuments()).toBe(2);
	});

	test("a goal already passed is met at once and then stays", async () => {
		await seed();
		// A week can roll x1.5 (#148): the half chest is an Epic one.
		await StoreItemModel.create([
			{ legacyId: 2517, name: "Epic Chest", quality: "epic", type: "chest" },
			{
				legacyId: 2518,
				name: "Legendary Chest",
				quality: "legendary",
				type: "chest",
			},
		]);
		await refreshCommunityChallenge(NOW);
		await CommunityChallengeWeekModel.updateOne(
			{ expiresAt: { $gt: NOW } },
			{ $set: { progress: 500 } }
		);
		expect((await setWeek(400)).current?.completed).toBe(true);
		await expect(setWeek(90_000)).rejects.toMatchObject({
			code: "ALREADY_COMPLETED",
		});
		expect((await running())?.goal).toBe(400);
	});

	test("without a running week there is nothing to set", async () => {
		await seed();
		expect((await communityGoalAdmin(NOW)).current).toBeNull();
		await expect(setWeek(10)).rejects.toMatchObject({ code: "NOT_FOUND" });
	});
});

describe("a staff form that is out of date", () => {
	const reason = "Testing";
	const conflict = { code: "EDIT_CONFLICT" };

	test("does not set the goal of another week, or over another change", async () => {
		await seed();
		await refreshCommunityChallenge(NOW);
		const week = (await running())?.week ?? 0;
		const save = (goal: number, seen: { goal: number; week: number }) =>
			setWeekGoal({ goal, reason, seen }, STAFF, NOW);
		await expect(
			save(50_000, { goal: 20_000, week: week - 1 })
		).rejects.toMatchObject(conflict);
		await save(50_000, { goal: 20_000, week });
		await expect(save(30_000, { goal: 20_000, week })).rejects.toMatchObject(
			conflict
		);
		expect((await running())?.goal).toBe(50_000);
		expect(await ServerLogModel.countDocuments()).toBe(1);
	});

	test("does not meet the goal at once without a word", async () => {
		await seed();
		await refreshCommunityChallenge(NOW);
		await setWeek(50_000);
		await CommunityChallengeWeekModel.updateOne(
			{ expiresAt: { $gt: NOW } },
			{ $set: { progress: 25_000 } }
		);
		// The automatic goal is 20,000.
		for (const goal of [24_000, null]) {
			// biome-ignore lint/performance/noAwaitInLoops: one save after the other
			await expect(
				setWeekGoal({ goal, meetsNow: false, reason }, STAFF, NOW)
			).rejects.toMatchObject({ code: "GOAL_MET_NOW" });
		}
		expect(await running()).toMatchObject({ goal: 50_000, status: "active" });
	});

	test("does not undo the goal, share or bonus of a contract", async () => {
		const id = String(await seed());
		const seen = { fixedGoal: null, sharePercent: null };
		await setPoolGoal(
			id,
			{ fixedGoal: 50_000, reason, seen, sharePercent: null },
			STAFF,
			NOW
		);
		await expect(
			setPoolGoal(
				id,
				{ fixedGoal: null, reason, seen, sharePercent: 50 },
				STAFF,
				NOW
			)
		).rejects.toMatchObject(conflict);

		const bonus = { hours: 24, kind: "xp" as const, strength: 100 };
		const none = { bonus: null };
		await setPoolBonus(id, { bonus, reason, seen: none }, STAFF, NOW);
		await expect(
			setPoolBonus(
				id,
				{ bonus: { ...bonus, hours: 2 }, reason, seen: none },
				STAFF,
				NOW
			)
		).rejects.toMatchObject(conflict);
		expect((await communityGoalAdmin(NOW)).pool[0]).toMatchObject({
			bonus,
			fixedGoal: 50_000,
			sharePercent: null,
		});
	});

	test("does not undo the stages of Overtime", async () => {
		await seed();
		const seen = (await communityGoalAdmin(NOW)).overtime?.next ?? [];
		const [first, ...rest] = seen;
		if (!first) {
			throw new Error("no stages");
		}
		const more = [{ ...first, count: first.count + 1 }, ...rest];
		await setOvertimeStages({ reason, seen, stages: more }, STAFF, NOW);
		await expect(
			setOvertimeStages({ reason, seen, stages: seen }, STAFF, NOW)
		).rejects.toMatchObject(conflict);
		expect((await communityGoalAdmin(NOW)).overtime?.next).toEqual(more);
	});
});

describe("the week that ran before the formula", () => {
	const old = async (goal: number) => {
		const challengeId = await seed();
		await CommunityChallengeWeekModel.create({
			challengeId,
			expiresAt: new Date(NOW.getTime() + 7 * DAY),
			goal,
			startedAt: NOW,
			week: 11,
		});
	};

	test("gets a lower goal, once", async () => {
		await old(5_000_000);
		expect(await planRunningWeek(NOW)).toEqual({
			from: 5_000_000,
			to: 20_000,
			week: 11,
		});
		expect(await planRunningWeek(NOW)).toBeNull();
		expect(await running()).toMatchObject({
			goal: 20_000,
			goalSource: "formula",
		});
	});

	test("never gets a higher one", async () => {
		await old(3000);
		await planRunningWeek(NOW);
		expect(await running()).toMatchObject({ goal: 3000, goalSource: "pool" });
	});
});

describe("a contract without a past week", () => {
	/** Four of its seven days are over: 10 of 40 players made 400 points. */
	const begin = async (startedAt: Date) => {
		const challengeId = await seed();
		await Promise.all([
			CommunityChallengeWeekModel.deleteMany({}),
			CommunityChallengeContributionModel.deleteMany({}),
		]);
		const week = await CommunityChallengeWeekModel.create({
			challengeId,
			expiresAt: new Date(startedAt.getTime() + 7 * DAY),
			goal: 3000,
			goalSource: "pool",
			progress: 400,
			startedAt,
			week: 11,
		});
		await CommunityChallengeContributionModel.insertMany(
			Array.from({ length: 10 }, (_, i) => ({
				points: 40,
				steamId: `helper-${i}`,
				weekId: week._id,
			}))
		);
	};

	test("gets a goal from its own first days, once", async () => {
		await begin(ago(4 * DAY));
		expect(await planRunningWeek(NOW)).toEqual({
			from: 3000,
			to: 700,
			week: 11,
		});
		expect(await planRunningWeek(NOW)).toBeNull();
		expect(await running()).toMatchObject({
			goal: 700,
			goalNumbers: { players: 40, pointsPerHelper: 70, sharePercent: 25 },
			goalSource: "start",
			status: "active",
		});
	});

	test("keeps its own number on the first day", async () => {
		await begin(ago(DAY / 2));
		expect(await planRunningWeek(NOW)).toBeNull();
		expect(await running()).toMatchObject({ goal: 3000, goalSource: "pool" });
	});
});
