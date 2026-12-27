// The campaign of Smissmas Sleigh Run (#2046) counted from real runs: the score
// step takes the whole score of a run, and the cap is paid once.
import {
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { sleighHatFor } from "@hype/contracts/flair-sleigh";
import { flyRun } from "@hype/contracts/sleigh-pilot";
import { sleighMs } from "@hype/contracts/sleigh-replay";
import { sleighDay } from "@hype/contracts/sleigh-season";
import {
	ChallengeModel,
	ChallengeSetModel,
	FlairUnlockModel,
	GamePlayerStateModel,
	LawModuleModel,
	LedgerEntryModel,
	mongoose,
	SleighRunModel,
	StoreItemModel,
	UserChallengeModel,
} from "@hype/db";
import { MAX_GAME_CHALLENGES } from "@hype/game-contract";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import { ensureSleighPack, sleighPack } from "../challenges/sleigh-pack";
import { type Oid, setupTestDb } from "../commerce/test-helpers";
import { player } from "../farm/test-helpers";
import {
	REPAIR_ID,
	repairSleighCampaign,
	repairSleighCampaignOnce,
	worthOf,
} from "./campaign-repair";
import { finishSleigh, startSleigh } from "./runs";

// The game domains register the counters on import, as in the running server,
// and connect to DATABASE_URL.
process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
await import("../game");

setDefaultTimeout(30_000);
setupTestDb("sleigh-campaign");

const NOW = new Date("2026-12-25T10:00:00Z");
const later = (from: Date, ms: number) => new Date(from.getTime() + ms);
const GOAL = 40_000;

beforeEach(async () => {
	if ((await ChallengeModel.countDocuments({})) > 0) {
		return;
	}
	await LawModuleModel.insertMany(
		sleighPack(2026).challenges.map(({ module }) => ({ code: module }))
	);
	await StoreItemModel.insertMany([
		{ legacyId: 2302, name: "XP", quality: "Mythic", type: "Display" },
		{ legacyId: 2303, name: "Gems", quality: "Mythic", type: "Display" },
	]);
	expect(await ensureSleighPack(NOW)).toMatchObject({ created: true });
});

/** Flies the day's route (always the same one) at `now` and hands it in. */
async function fly(userId: string, now: Date, ticks?: number) {
	const issued = await startSleigh(
		userId,
		{ day: sleighDay(now), mode: "daily" },
		{ now }
	);
	const { game, moves } = flyRun(issued.seed, ticks);
	const over = later(now, sleighMs(moves.ticks));
	await finishSleigh(userId, issued.id, moves, { now: over });
	return {
		again: () => finishSleigh(userId, issued.id, moves, { now: over }),
		game,
	};
}

async function progressOf(userId: Oid) {
	const [steps, rows] = await Promise.all([
		ChallengeModel.find({}, { name: 1 }).lean(),
		UserChallengeModel.find({ userId }).lean(),
	]);
	return Object.fromEntries(
		rows.map(({ challengeId, progress, status }) => [
			steps.find(({ _id }) => _id.equals(challengeId))?.name,
			[progress, status],
		])
	);
}

describe("the sleigh campaign, flown", () => {
	test("a run adds its whole score, a worse one after it nothing", async () => {
		const p = await player();
		const { game } = await fly(p.id, NOW, 2500);
		// More than the 120 a game server may send at once, less than the goal.
		expect(game.score).toBeGreaterThan(120);
		expect(game.score).toBeLessThan(GOAL);
		expect(await progressOf(p.userId)).toMatchObject({
			"Special Delivery": [game.delivered, "active"],
			"Top of the Nice List": [game.score, "active"],
		});
		await fly(p.id, later(NOW, 600_000), 600);
		expect((await progressOf(p.userId))["Top of the Nice List"]).toEqual([
			game.score,
			"active",
		]);
	});

	test("all three steps give the cap and the Gems once", async () => {
		const p = await player();
		for (let n = 0; n < 4; n += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one run after the other, as a player flies them
			const { again } = await fly(p.id, later(NOW, n * 600_000));
			await expect(again()).rejects.toMatchObject({ status: 409 });
		}
		expect(await progressOf(p.userId)).toEqual({
			"Home by Midnight": [3, "completed"],
			"Special Delivery": [100, "completed"],
			"Top of the Nice List": [GOAL, "completed"],
		});
		expect(
			await FlairUnlockModel.countDocuments({
				itemId: sleighHatFor(2026),
				steamId: p.steamId,
			})
		).toBe(1);
		const gems = await LedgerEntryModel.find({
			currency: "gems",
			reason: "site:challenges.setCompleted",
			userId: p.userId,
		}).lean();
		expect(gems.map(({ delta }) => delta)).toEqual([250]);
	});
});

describe("a run started in December and over in January", () => {
	/** Takes off a minute before the campaign ends, lands after it did. */
	async function flyPastMidnight(userId: string) {
		const start = new Date("2026-12-31T23:59:00Z");
		const issued = await startSleigh(
			userId,
			{ day: sleighDay(start), mode: "daily" },
			{ now: start }
		);
		const { game, moves } = flyRun(issued.seed, 2500);
		await finishSleigh(userId, issued.id, moves, {
			now: new Date("2027-01-01T00:05:00Z"),
		});
		return game;
	}

	test("it counts for the campaign, and as a play of its own day", async () => {
		const p = await player();
		const game = await flyPastMidnight(p.id);
		expect(game.delivered).toBeGreaterThan(0);
		expect(await progressOf(p.userId)).toMatchObject({
			"Special Delivery": [game.delivered, "active"],
			"Top of the Nice List": [game.score, "active"],
		});
		const state = await GamePlayerStateModel.findOne({
			steamId: p.steamId,
		}).lean<{ daily?: { day?: string; totals?: Record<string, number> } }>();
		expect(state?.daily?.day).toBe("2027-01-01");
		expect(state?.daily?.totals?.["arcade:xp:sleigh"]).toBeGreaterThan(0);
	});

	test("the last present still gives the cap and the Gems", async () => {
		const p = await player();
		await flyShort(p);
		await UserChallengeModel.updateMany(
			{ userId: p.userId },
			{ $set: { completedAt: NOW, status: "completed" } }
		);
		const presents = await ChallengeModel.findOne({
			name: "Special Delivery",
		}).lean();
		await UserChallengeModel.updateOne(
			{ challengeId: presents?._id, userId: p.userId },
			{ $set: { completedAt: null, progress: 99, status: "active" } }
		);
		await flyPastMidnight(p.id);
		expect((await progressOf(p.userId))["Special Delivery"]).toEqual([
			100,
			"completed",
		]);
		expect(
			await FlairUnlockModel.countDocuments({
				itemId: sleighHatFor(2026),
				steamId: p.steamId,
			})
		).toBe(1);
		expect(
			await LedgerEntryModel.countDocuments({
				currency: "gems",
				delta: 250,
				userId: p.userId,
			})
		).toBe(1);
	});
});

/** What a player's runs left behind while a play counted 120 points at most. */
async function cutScore(userId: Oid, progress = 120) {
	const step = await ChallengeModel.findOne({
		name: "Top of the Nice List",
	}).lean();
	await UserChallengeModel.updateOne(
		{ challengeId: step?._id, userId },
		{ $set: { completedAt: null, progress, status: "active" } }
	);
}

/** A short run, and the step of the tree as a longer one would have left it. */
async function flyShort(p: Awaited<ReturnType<typeof player>>) {
	await fly(p.id, NOW, 600);
	const step = await ChallengeModel.findOne({
		name: "Home by Midnight",
	}).lean();
	await UserChallengeModel.create({
		challengeId: step?._id,
		progress: 0,
		setId: step?.setId,
		status: "active",
		steamId: p.steamId,
		userId: p.userId,
	});
}

const savedRun = (userId: Oid, finishedAt: string, delivered: number) => ({
	delivered,
	finished: delivered > 0,
	finishedAt: new Date(finishedAt),
	mode: "free",
	score: delivered * 10,
	seed: 1,
	startedAt: new Date(finishedAt),
	status: "done",
	userId,
	year: 2026,
});

describe("runs that were counted short", () => {
	// Every player here is put right before the next test starts.
	const at = later(NOW, 7_200_000);

	test("a step goes up to what the runs are worth, and only once", async () => {
		const p = await player();
		const { game } = await fly(p.id, NOW, 2500);
		await fly(p.id, later(NOW, 600_000), 600);
		const right = await progressOf(p.userId);
		await cutScore(p.userId);
		const short = await progressOf(p.userId);

		// A dry run counts and writes nothing.
		expect(await repairSleighCampaign({ apply: false, now: at })).toEqual({
			players: 1,
			raised: 0,
			runs: 2,
			skipped: 0,
		});
		expect(await progressOf(p.userId)).toEqual(short);

		expect(await repairSleighCampaign({ apply: true, now: at })).toEqual({
			players: 1,
			raised: 1,
			runs: 2,
			skipped: 0,
		});
		expect(await progressOf(p.userId)).toEqual(right);
		expect(right["Top of the Nice List"]).toEqual([game.score, "active"]);
		expect(await repairSleighCampaign({ apply: true, now: at })).toEqual({
			players: 0,
			raised: 0,
			runs: 0,
			skipped: 0,
		});
		expect(await progressOf(p.userId)).toEqual(right);

		// More than the runs are worth stays as it is.
		await cutScore(p.userId, game.score + 5);
		await repairSleighCampaign({ apply: true, now: at });
		expect((await progressOf(p.userId))["Top of the Nice List"]).toEqual([
			game.score + 5,
			"active",
		]);
	});

	test("a day is worth no more than its limits", () => {
		const id = new mongoose.Types.ObjectId();
		const run = (day: string) => ({
			...savedRun(id, `${day}T12:00:00Z`, 90),
			_id: id,
		});
		const full = Array.from({ length: 12 }, () => run("2026-12-23"));
		expect(Object.fromEntries(worthOf([...full, run("2026-12-24")]))).toEqual({
			arcade_sleigh_present: 390,
			arcade_sleigh_score: 900,
			arcade_sleigh_tree: 11,
		});
	});

	test("only finished runs of this December with a delivery count", async () => {
		const p = await player();
		await flyShort(p);
		await SleighRunModel.deleteMany({ userId: p.userId });
		await SleighRunModel.insertMany([
			...Array.from({ length: 12 }, () =>
				savedRun(p.userId, "2026-12-24T12:00:00Z", 1)
			),
			savedRun(p.userId, "2026-12-23T12:00:00Z", 0),
			{ ...savedRun(p.userId, "2026-12-23T12:00:00Z", 50), status: "open" },
			{ ...savedRun(p.userId, "2025-12-23T12:00:00Z", 50), year: 2025 },
		]);
		await UserChallengeModel.updateMany(
			{ userId: p.userId },
			{ $set: { progress: 0 } }
		);
		await repairSleighCampaign({ apply: true, now: at });
		expect(await progressOf(p.userId)).toEqual({
			"Home by Midnight": [3, "completed"],
			"Special Delivery": [12, "active"],
			"Top of the Nice List": [10, "active"],
		});
	});

	test("the last step gives the cap and the Gems once", async () => {
		const p = await player();
		await flyShort(p);
		await SleighRunModel.insertMany(
			["2026-12-22", "2026-12-23", "2026-12-24"].map((day) => ({
				...savedRun(p.userId, `${day}T12:00:00Z`, 90),
				score: 98_545,
			}))
		);
		await repairSleighCampaign({ apply: true, now: at });
		await repairSleighCampaign({ apply: true, now: at });
		expect(await progressOf(p.userId)).toEqual({
			"Home by Midnight": [3, "completed"],
			"Special Delivery": [100, "completed"],
			"Top of the Nice List": [GOAL, "completed"],
		});
		expect(
			await FlairUnlockModel.countDocuments({
				itemId: sleighHatFor(2026),
				steamId: p.steamId,
			})
		).toBe(1);
		expect(
			await LedgerEntryModel.countDocuments({
				currency: "gems",
				delta: 250,
				userId: p.userId,
			})
		).toBe(1);
	});

	test("it stops for good once nothing is left to raise", async () => {
		const p = await player();
		await fly(p.id, NOW, 600);
		await cutScore(p.userId, 1);
		const marked = () =>
			mongoose.connection
				.collection<{ _id: string }>("data_migrations")
				.countDocuments({ _id: REPAIR_ID });
		const once = (last: boolean) => repairSleighCampaignOnce({ last, now: at });
		expect(await once(true)).toMatchObject({ players: 1, raised: 1 });
		expect(await once(false)).toMatchObject({ players: 0 });
		expect(await marked()).toBe(0);
		expect(await once(true)).toMatchObject({ players: 0 });
		expect(await marked()).toBe(1);
		await cutScore(p.userId, 1);
		expect(await once(true)).toBeNull();
	});
});

test("a player with more challenges than the game holds still gets all three", async () => {
	const p = await player();
	const module = await LawModuleModel.findOne({}).lean();
	const set = await ChallengeSetModel.create({
		categoryId: new mongoose.Types.ObjectId(),
		enabled: true,
		// Ends before the campaign, so the game's list keeps these first.
		expiresAt: later(NOW, 3_600_000),
		name: "Many",
	});
	const many = await ChallengeModel.insertMany(
		Array.from({ length: MAX_GAME_CHALLENGES }, (_, n) => ({
			lawModuleId: module?._id,
			name: `Other ${n}`,
			points: 1_000_000,
			setId: set._id,
		}))
	);
	await UserChallengeModel.insertMany(
		many.map(({ _id }) => ({
			challengeId: _id,
			setId: set._id,
			status: "active",
			steamId: p.steamId,
			userId: p.userId,
		}))
	);
	const { game } = await fly(p.id, NOW, 2500);
	expect(await progressOf(p.userId)).toMatchObject({
		"Special Delivery": [game.delivered, "active"],
		"Top of the Nice List": [game.score, "active"],
	});
	await ChallengeModel.deleteMany({ setId: set._id });
	await UserChallengeModel.deleteMany({ setId: set._id });
	await ChallengeSetModel.deleteOne({ _id: set._id });
});
