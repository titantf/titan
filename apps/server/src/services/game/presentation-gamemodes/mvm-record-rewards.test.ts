// What a ranked MvM run pays for new best times, players passed and first stars
// (#1980) end to end: each reward, each rule, a double send and invalid runs.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	FoundEntryModel,
	GamePresenceModel,
	GameRateWindowModel,
	NotificationModel,
	NovusMissionCompletionModel,
	NovusStarRewardModel,
	NovusWaveModel,
	RconCommandModel,
	StoreItemModel,
} from "@hype/db";
import { MVM_RATING } from "@hype/game-contract";

import type { App } from "../../../app";
import { setRunValid } from "../../admin/mission-runs";
import { missionRecords, missionsOfMap } from "../../stats/mission-records";
import {
	A,
	B,
	clears,
	complete,
	FAST,
	FIELD,
	known,
	mvmServer,
	playWaves,
	RUN,
	run,
	WAVES,
	xpOf,
} from "../testing/mvm";
import { clearGameDb, setupGameTests } from "../testing/setup";
import type { SimServer } from "../testing/sim";
import { payOwedStars } from "./mvm-star-rewards";

const DAY_MS = 86_400_000;
const MONGO_ID = 24;

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([
		"FoundEntry",
		"NovusMap",
		"NovusMission",
		"NovusMissionCompletion",
		"NovusSession",
		"NovusStarReward",
		"NovusStarTimes",
		"NovusWave",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

const idOf = (n: number, letter: string) =>
	n.toString(16).padStart(MONGO_ID, letter);
const rival = (n: number) => `7656119800000${String(5000 + n)}`;

/** A ranked run of each other player, one player per time. */
const rivals = (seconds: readonly number[]) =>
	NovusMissionCompletionModel.insertMany(
		seconds.map((time, i) => ({
			...FIELD,
			completedAt: new Date(Date.now() - DAY_MS),
			sessionId: idOf(i, "a"),
			steamId: rival(i),
			time,
			unranked: "",
			waves: WAVES,
			wavesPlayed: WAVES,
		}))
	);

/** The chests, which the test catalogue does not have. */
const chests = () =>
	StoreItemModel.create(
		(
			[
				["Common", 870],
				["Uncommon", 2515],
				["Rare", 2516],
				["Epic", 2517],
				["Legendary", 2518],
			] as const
		).map(([name, legacyId]) => ({
			legacyId,
			name: `${name} Chest`,
			quality: name.toLowerCase(),
			type: "chest",
		}))
	);

interface Finished {
	rewards: { lines: string[]; steamId: string }[];
	sessionId: string;
}

/**
 * A and B play a mission to its end. The credits are too few for a bonus, so
 * the XP is that of these rewards alone while the mission has no star times. A
 * run starts with a fresh minute: a real one is never over within the same one.
 */
async function finish(
	sim: SimServer,
	sessionKey: string,
	extra: Record<string, unknown> = {},
	ofB = WAVES
) {
	await GameRateWindowModel.deleteMany({});
	const before = await xpOf(A);
	await playWaves(sim, sessionKey, ofB);
	return await end(sim, sessionKey, extra, before);
}

async function end(
	sim: SimServer,
	sessionKey: string,
	extra: Record<string, unknown>,
	before: number
) {
	const { rewards, sessionId } = (await run(
		sim,
		"mvm.mission.complete",
		complete(sessionKey, { creditsAcquired: 700, ...extra })
	)) as unknown as Finished;
	const linesOf = (steamId: string) =>
		rewards.find((row) => row.steamId === steamId)?.lines ?? [];
	return {
		id: sessionId,
		lines: linesOf(A),
		linesOfB: linesOf(B),
		xp: (await xpOf(A)) - before,
	};
}

/** Every saved run was played a day earlier. */
async function nextDay() {
	for (const row of await NovusMissionCompletionModel.find({}).lean()) {
		// biome-ignore lint/performance/noAwaitInLoops: a handful of rows
		await NovusMissionCompletionModel.updateOne(
			{ _id: row._id },
			{ $set: { completedAt: new Date(row.completedAt.getTime() - DAY_MS) } }
		);
	}
}

describe("a new best time", () => {
	test("the first time on an empty board is a PR", async () => {
		const sim = await mvmServer(app);
		const one = await finish(sim, "session-one");
		expect(one).toMatchObject({
			lines: ["New PR, first time here: +500 XP"],
			linesOfB: ["New PR, first time here: +500 XP"],
			xp: 500,
		});
		expect(
			await NovusMissionCompletionModel.findOne({ steamId: A }).lean()
		).toMatchObject({
			bonusXp: 0,
			passed: [],
			rewards: [{ kind: "pr", xp: 500 }],
		});
		expect(await RconCommandModel.countDocuments({})).toBe(0);
	});

	test("a PR pays once a mission and day, and must be 1% faster", async () => {
		const sim = await mvmServer(app);
		await finish(sim, "session-one");
		expect((await finish(sim, "session-two", { durationSec: 1100 })).xp).toBe(
			0
		);
		await nextDay();
		expect((await finish(sim, "session-three", { durationSec: 1095 })).xp).toBe(
			0
		);
		expect(
			await finish(sim, "session-four", { durationSec: 1000 })
		).toMatchObject({
			lines: ["New PR, 1 min 35 s faster: +500 XP"],
			xp: 500,
		});
	});

	test("a WR pays more and is told to the other servers", async () => {
		const other = await mvmServer(app);
		const sim = await mvmServer(app);
		await chests();
		await rivals([1300, 1400]);
		const one = await finish(sim, "session-one");
		expect(one).toMatchObject({
			lines: [
				"New WR, 1 min 40 s faster: +2,000 XP and an Epic Chest",
				"Passed 2 players, now 1st: +200 XP",
			],
			xp: 2200,
		});
		const told = await RconCommandModel.find({}).lean();
		expect(told).toHaveLength(1);
		expect(told[0]?.command).toContain("new record");
		expect(told[0]?.command).toContain("20:00, 1 min 40 s faster");
		expect(String(told[0]?.serverId)).not.toBe(
			String(
				(await NovusMissionCompletionModel.findOne({ steamId: A }).lean())
					?.serverId
			)
		);
		expect(other).toBeDefined();
	});

	test("a record with the extended upgrades is told as one", async () => {
		await mvmServer(app);
		const sim = await mvmServer(app);
		await chests();
		// Without them somebody was faster: that record stays.
		await rivals([1000]);
		await clears([1300], { extendedUpgrades: true });
		await finish(sim, "session-one", { extendedUpgrades: true });
		const told = await RconCommandModel.find({}).lean();
		expect(told).toHaveLength(1);
		expect(told[0]?.command).toContain(" with extended upgrades{titanwhite}: ");
	});

	test("the chest of an answer the game only logs waits for the player (#3316)", async () => {
		const seenOn = async (sentAgoSec: number, sessionKey: string) => {
			await clearGameDb();
			const sim = await mvmServer(app);
			await chests();
			await rivals([1300, 1400]);
			// They joined long before: the end of a run needs them on the server then.
			await GamePresenceModel.updateMany(
				{},
				{ $set: { startedAt: new Date(Date.now() - DAY_MS / 24) } }
			);
			await playWaves(sim, sessionKey);
			const row = sim.emit(
				"mvm.mission.complete",
				null,
				complete(sessionKey, { creditsAcquired: 700 }),
				{ occurredAt: sim.now() - sentAgoSec }
			);
			const { results } = await sim.flush();
			expect(results.get(sim.eventId(row.seq))).toMatchObject({
				status: "applied",
			});
			const found = await FoundEntryModel.find({
				"earned.kind": "mission",
				steamId: A,
			}).lean();
			expect(found).toHaveLength(1);
			return found[0]?.seenOn;
		};
		expect(await seenOn(0, "session-now")).toBe("game");
		expect(await seenOn(90, "session-late")).toBeNull();
	});

	test("a tie is no WR and passes nobody", async () => {
		const sim = await mvmServer(app);
		await rivals([FAST]);
		expect((await finish(sim, "session-one")).lines).toEqual([
			"New PR, first time here: +500 XP",
		]);
	});

	test("an end that is sent twice pays once", async () => {
		const sim = await mvmServer(app);
		await finish(sim, "session-one");
		expect(await end(sim, "session-one", {}, await xpOf(A))).toMatchObject({
			lines: [],
			xp: 0,
		});
	});

	test("an unranked run, too few waves and the daily limit pay nothing", async () => {
		const sim = await mvmServer(app);
		expect(
			await finish(sim, "session-one", { unranked: "settings" })
		).toMatchObject({ lines: [], xp: 0 });
		expect((await finish(sim, "session-two", {}, 1)).linesOfB).toEqual([]);
		await NovusMissionCompletionModel.insertMany(
			Array.from({ length: MVM_RATING.paidPerDay }, (_, i) => ({
				...FIELD,
				completedAt: new Date(),
				popfile: "mvm_ma_test_other",
				rewards: [{ kind: "pr", xp: 500 }],
				sessionId: idOf(i, "b"),
				steamId: B,
				time: 5000,
				unranked: "",
				waves: WAVES,
			}))
		);
		expect((await finish(sim, "session-three")).linesOfB).toEqual([]);
	});
});

describe("players passed on the board", () => {
	test("pay up to half of the mission's XP", async () => {
		const sim = await mvmServer(app);
		await rivals([1000, ...Array.from({ length: 12 }, (_, i) => 1300 + i)]);
		expect(await finish(sim, "session-one")).toMatchObject({
			lines: [
				"New PR, first time here: +500 XP",
				"Passed 12 players, now 2nd: +1,000 XP",
			],
			xp: 1500,
		});
	});

	test("pay once each, also when the first run is invalid later", async () => {
		const sim = await mvmServer(app);
		await rivals([1000, 1300, 1400]);
		const one = await finish(sim, "session-one", { durationSec: 1350 });
		expect(one.lines).toContain("Passed 1 player, now 3rd: +100 XP");
		await setRunValid({ id: null, name: "Staff" }, one.id, {
			reason: "Not a fair run.",
			valid: false,
		});
		// The player of 1400 s was paid for; the one of 1300 s was not.
		expect((await finish(sim, "session-two")).lines).toEqual([
			"Passed 1 player, now 2nd: +100 XP",
		]);
	});
});

describe("wave records", () => {
	const wave = (n: number, sessionKey: string, durationSec: number) => ({
		...RUN,
		durationMs: durationSec * 1000,
		durationSec,
		players: [A, B].map((steamId) => ({ class: 1, steamId })),
		sessionKey,
		success: true,
		wave: n,
	});

	test("pay a little for each wave, the first time of a wave pays nothing", async () => {
		const sim = await mvmServer(app);
		await NovusWaveModel.insertMany(
			[1, 2].map((n) => ({
				...FIELD,
				playedAt: new Date(Date.now() - DAY_MS),
				sessionId: idOf(1, "a"),
				steamId: rival(1),
				success: true,
				time: 120,
				unranked: "",
				wave: n,
			}))
		);
		const one = await finish(sim, "session-one");
		expect(one.lines).toEqual([
			"New PR, first time here: +500 XP",
			"2 wave WRs: +200 XP",
		]);
		const before = await xpOf(A);
		await run(sim, "mvm.wave", wave(1, "session-two", 90));
		await run(sim, "mvm.wave", wave(1, "session-two", 80));
		await run(sim, "mvm.wave", wave(2, "session-two", 99.5));
		await run(sim, "mvm.wave", wave(3, "session-two", 100));
		expect(await end(sim, "session-two", {}, before)).toMatchObject({
			lines: ["1 wave PR: +20 XP"],
			xp: 20,
		});
	});
});

describe("a run that counts again", () => {
	test("pays its records once", async () => {
		const sim = await mvmServer(app);
		const { id, xp } = await finish(sim, "session-one", {
			invalid: { reason: "command", wave: 2 },
			unranked: "admin",
		});
		expect(xp).toBe(0);
		const before = await xpOf(A);
		const setValid = (valid: boolean) =>
			setRunValid({ id: null, name: "Staff" }, id, {
				reason: "A command of ours made it invalid.",
				valid,
			});
		await setValid(true);
		expect((await xpOf(A)) - before).toBe(500);
		await setValid(false);
		await setValid(true);
		expect((await xpOf(A)) - before).toBe(500);
	});
});

describe("first stars", () => {
	const paidStars = async (steamId: string) =>
		(
			await NovusStarRewardModel.find({ steamId })
				.sort({ mission: 1, star: 1 })
				.lean()
		).map(({ chest, star }) => [star, chest]);

	/** A finished run of A from before these rewards. */
	const older = (popfile: string, stars: number, n: number) => ({
		...FIELD,
		bonusXp: 0,
		completedAt: new Date(Date.now() - n * DAY_MS),
		popfile,
		sessionId: idOf(n, "c"),
		stars,
		steamId: A,
		time: 2000,
		unranked: "",
		waves: WAVES,
		wavesPlayed: WAVES,
	});

	test("pay a chest each, once a mission", async () => {
		const sim = await mvmServer(app);
		await chests();
		await known();
		const one = await finish(sim, "session-one");
		expect(one.lines).toContain(
			"First 2, 3, 4 and 5 stars on this mission: Common, Uncommon, Rare and Epic Chest"
		);
		const all = [
			[2, "Common"],
			[3, "Uncommon"],
			[4, "Rare"],
			[5, "Epic"],
		];
		expect(await paidStars(A)).toEqual(all);
		const two = await finish(sim, "session-two");
		expect(two.lines).toEqual([]);
		expect(await payOwedStars()).toEqual({ starRewards: 0 });
		expect(await paidStars(A)).toEqual(all);
	});

	test("of older runs are paid by the job, once, with one notification", async () => {
		await mvmServer(app);
		await chests();
		await NovusMissionCompletionModel.insertMany([
			older(RUN.popfile, 3, 2),
			older(RUN.popfile, 2, 3),
			// Not ranked, and of a dev server.
			{ ...older("mvm_ma_test_a", 5, 4), unranked: "late" },
			{ ...older("mvm_ma_test_b", 5, 5), bonusXp: undefined },
			// Fewer than half of the waves.
			{ ...older("mvm_ma_test_c", 5, 6), wavesPlayed: 1 },
		]);
		const before = await xpOf(A);
		expect(await payOwedStars()).toEqual({ starRewards: 2 });
		expect(await payOwedStars()).toEqual({ starRewards: 0 });
		expect(await paidStars(A)).toEqual([
			[2, "Common"],
			[3, "Uncommon"],
		]);
		expect(await xpOf(A)).toBe(before);
		expect(
			await NovusMissionCompletionModel.findOne({ stars: 3 }).lean()
		).toMatchObject({ rewards: [{ star: 2 }, { star: 3 }] });
		expect(await NotificationModel.countDocuments({ type: "mvm.stars" })).toBe(
			1
		);
	});

	test("5 stars on every mission of a map pay a Legendary Chest", async () => {
		await mvmServer(app);
		await chests();
		const map = "mvm_coaltown";
		const missions = missionsOfMap(await missionRecords(), map).filter(
			({ tier }) => tier !== "other"
		);
		expect(missions.length).toBeGreaterThan(1);
		const rows = missions.map(({ id }, i) => ({ ...older(id, 5, i + 1), map }));
		await NovusMissionCompletionModel.insertMany(rows.slice(1));
		await payOwedStars();
		const whole = () => NovusStarRewardModel.findOne({ mission: "" }).lean();
		expect(await whole()).toBeNull();
		await NovusMissionCompletionModel.insertMany(rows.slice(0, 1));
		expect(await payOwedStars()).toEqual({ starRewards: 5 });
		expect(await whole()).toMatchObject({
			chest: "Legendary",
			map,
			steamId: A,
		});
	});
});
