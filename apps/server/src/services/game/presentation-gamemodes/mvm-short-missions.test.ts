// Missions too short for rewards (#1993) end to end: what they pay when they are
// finished, in every job that pays later, and that a mission is judged by its
// robots and never by the time of a run.
import {
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	GameRateWindowModel,
	NovusMissionCompletionModel,
	NovusStarRewardModel,
	NovusStarTimesModel,
	ServerMissionModel,
	StoreItemModel,
} from "@hype/db";
import type { MvmLoad, MvmStarTimesResponse } from "@hype/game-contract";

import type { App } from "../../../app";
import { setRunValid } from "../../admin/mission-runs";
import { failOnCall } from "../../market/testing/failpoint";
import { clearCache } from "../../stats/cache";
import { missionRecords, missionsOfMap } from "../../stats/mission-records";
import {
	A,
	complete,
	FAST,
	FIELD,
	LOAD,
	mvmServer,
	oneRobot,
	playWaves,
	RUN,
	run,
	WAVES,
	xpOf,
} from "../testing/mvm";
import { clearGameDb, setupGameTests } from "../testing/setup";
import type { SimServer } from "../testing/sim";
import { rateAgain } from "./mvm-rate-again";
import { payOwedStars } from "./mvm-star-rewards";

const DAY_MS = 86_400_000;
/** 2,000 XP for the mission: 50% for 5 stars, 25% for the credits, a tenth of it. */
const SHORT_XP = 150;
/** All of it, and 500 XP for the first time on the board. */
const FULL_XP = 2000;

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([
		"NovusMap",
		"NovusMission",
		"NovusMissionCompletion",
		"NovusSession",
		"NovusStarReward",
		"NovusStarTimes",
		"NovusWave",
	]);
}, 120_000);

/** An empty database with the chests, which the test catalogue does not have. */
async function fresh() {
	await clearGameDb();
	clearCache();
	await StoreItemModel.create(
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
}

beforeEach(fresh);

afterEach(() => {
	clearCache();
});

/** What a game server sent of the mission, and star times of its clears. */
const sent = (load: MvmLoad, extra: Record<string, unknown> = {}) =>
	NovusStarTimesModel.create({ ...FIELD, load, ...extra });

/** A and B finish the mission in `durationSec`; what A got. */
async function finish(
	sim: SimServer,
	durationSec: number,
	extra: Record<string, unknown> = {}
) {
	await GameRateWindowModel.deleteMany({});
	const before = await xpOf(A);
	await playWaves(sim, "session-one");
	const { rewards, sessionId } = (await run(
		sim,
		"mvm.mission.complete",
		complete("session-one", { durationSec, ...extra })
	)) as unknown as {
		rewards: { lines: string[]; steamId: string }[];
		sessionId: string;
	};
	return {
		chests: await NovusStarRewardModel.countDocuments({ steamId: A }),
		id: sessionId,
		lines: rewards.find(({ steamId }) => steamId === A)?.lines ?? [],
		xp: (await xpOf(A)) - before,
	};
}

const rowOfA = () => NovusMissionCompletionModel.findOne({ steamId: A }).lean();

/** A finished run of A that was never paid for. */
const older = (extra: Record<string, unknown> = {}) => ({
	...FIELD,
	bonusXp: 0,
	completedAt: new Date(Date.now() - DAY_MS),
	sessionId: "c".repeat(24),
	stars: 5,
	steamId: A,
	time: 2,
	unranked: "",
	waves: WAVES,
	wavesPlayed: WAVES,
	...extra,
});

describe("a finished mission", () => {
	test("of one robot pays a little XP and nothing else, and is saved", async () => {
		const sim = await mvmServer(app);
		await sent(oneRobot());
		expect(await finish(sim, 2)).toMatchObject({
			chests: 0,
			lines: [],
			xp: SHORT_XP,
		});
		expect(await rowOfA()).toMatchObject({
			bonusXp: SHORT_XP,
			rewards: [],
			stars: 5,
			time: 2,
			unranked: "",
		});
	});

	test("just under the limit pays the same, just over it everything", async () => {
		const sim = await mvmServer(app);
		await sent(oneRobot(139));
		expect(await finish(sim, 2)).toMatchObject({ chests: 0, xp: SHORT_XP });
		await fresh();
		const next = await mvmServer(app);
		await sent(oneRobot(143));
		const over = await finish(next, 2);
		expect(over).toMatchObject({ chests: 4, xp: FULL_XP });
		expect(over.lines).toContain("New PR, first time here: +500 XP");
	});

	test("of the usual length pays what it always did", async () => {
		const sim = await mvmServer(app);
		await sent(LOAD);
		// 2 stars and an A+: 35%, and the first time on the board.
		expect(await finish(sim, FAST)).toMatchObject({ chests: 1, xp: 1200 });
	});

	test("is judged by what the server says of it, also the first time", async () => {
		const sim = await mvmServer(app);
		expect(await finish(sim, 2, { load: oneRobot() })).toMatchObject({
			chests: 0,
			xp: SHORT_XP,
		});
	});

	test("that nobody can read pays as before", async () => {
		const sim = await mvmServer(app);
		// 25% for the credits: there are no stars without star times.
		expect(await finish(sim, 2)).toMatchObject({ chests: 0, xp: 1000 });
	});

	test("is never short or long through the times of its runs", async () => {
		const sim = await mvmServer(app);
		await sent(LOAD, { clears: 50, times: [2, 2, 2, 2] });
		expect(await finish(sim, 2)).toMatchObject({ chests: 4, xp: FULL_XP });
		await fresh();
		const next = await mvmServer(app);
		await sent(oneRobot(), { clears: 50, times: [1440, 1800, 2160, 2880] });
		expect(await finish(next, 1200)).toMatchObject({
			chests: 0,
			xp: SHORT_XP,
		});
	});
});

describe("what is paid later", () => {
	test("owed stars are not paid for a short mission", async () => {
		await mvmServer(app);
		await sent(oneRobot());
		await NovusMissionCompletionModel.insertMany([
			older(),
			older({ popfile: "mvm_ma_test_other", sessionId: "d".repeat(24) }),
		]);
		expect(await payOwedStars()).toEqual({ starRewards: 4 });
		expect(
			await NovusStarRewardModel.distinct("mission", { steamId: A })
		).toEqual(["mvm_ma_test_other"]);
		expect(await payOwedStars()).toEqual({ starRewards: 0 });
	});

	test("a run whose stars fail does not keep back the next one (#4065)", async () => {
		await mvmServer(app);
		await NovusMissionCompletionModel.insertMany([
			older(),
			older({ popfile: "mvm_ma_test_other", sessionId: "d".repeat(24) }),
		]);
		const armed = failOnCall(NovusStarRewardModel, "create");
		try {
			await expect(payOwedStars()).rejects.toThrow(
				"1 runs did not get the chests for their stars"
			);
		} finally {
			armed.restore();
		}
		const missions = () =>
			NovusStarRewardModel.distinct("mission", { steamId: A });
		expect(await missions()).toHaveLength(1);
		expect(await payOwedStars()).toEqual({ starRewards: 4 });
		expect(await missions()).toHaveLength(2);
	});

	test("a run that counts again pays the little XP only", async () => {
		const sim = await mvmServer(app);
		await sent(oneRobot());
		const { id, xp } = await finish(sim, 2, {
			invalid: { reason: "command", wave: 2 },
			unranked: "admin",
		});
		expect(xp).toBe(0);
		const before = await xpOf(A);
		await setRunValid({ id: null, name: "Staff" }, id, {
			reason: "A command of ours made it invalid.",
			valid: true,
		});
		expect((await xpOf(A)) - before).toBe(SHORT_XP);
		expect(await rowOfA()).toMatchObject({ bonusXp: SHORT_XP, rewards: [] });
	});

	test("stars that are given later add a tenth of their XP", async () => {
		await mvmServer(app);
		await sent(oneRobot());
		await NovusMissionCompletionModel.create(
			older({ bonusXp: 50, creditGrade: "A+", stars: undefined })
		);
		const before = await xpOf(A);
		expect((await rateAgain()).runs).toBe(1);
		expect((await xpOf(A)) - before).toBe(100);
		expect(await rowOfA()).toMatchObject({ bonusXp: 150, stars: 5 });
	});
});

test("the game servers are told the part of the XP it pays", async () => {
	const sim = await mvmServer(app);
	const percent = async (load: MvmLoad, popfile: string) => {
		const res = await sim.request("POST", "/mvm/star-times", {
			...FIELD,
			load,
			popfile,
		});
		return ((await res.json()) as MvmStarTimesResponse).missionXpPercent;
	};
	expect(await percent(oneRobot(), RUN.popfile)).toBe(10);
	expect(await percent(LOAD, "mvm_ma_test_other")).toBe(100);
});

test("the pages know it, and its map's reward does not need it", async () => {
	await mvmServer(app);
	const map = "mvm_coaltown";
	const listed = async () =>
		missionsOfMap(await missionRecords(), map).filter(
			({ tier }) => tier !== "other"
		);
	const [short, ...others] = await listed();
	expect(others.length).toBeGreaterThan(1);
	await sent(oneRobot(), { map, popfile: short?.id });
	clearCache();
	expect(
		(await listed()).filter(({ tooShort }) => tooShort).map(({ id }) => id)
	).toEqual([short?.id ?? ""]);
	await NovusMissionCompletionModel.insertMany(
		others.map(({ id }, i) =>
			older({
				map,
				popfile: id,
				sessionId: i.toString(16).padStart(24, "d"),
			})
		)
	);
	await payOwedStars();
	expect(
		await NovusStarRewardModel.findOne({ mission: "" }).lean()
	).toMatchObject({ chest: "Legendary", map, steamId: A });
});

test("a map's reward is paid when its last open mission stops counting", async () => {
	await mvmServer(app);
	const map = "mvm_coaltown";
	const [last, ...others] = missionsOfMap(await missionRecords(), map).filter(
		({ tier }) => tier !== "other"
	);
	await NovusMissionCompletionModel.insertMany(
		others.map(({ id }, i) =>
			older({
				map,
				popfile: id,
				sessionId: i.toString(16).padStart(24, "d"),
			})
		)
	);
	expect(await payOwedStars()).toEqual({ starRewards: others.length * 4 });
	expect(await payOwedStars()).toEqual({ starRewards: 0 });
	expect(await NovusStarRewardModel.countDocuments({ mission: "" })).toBe(0);

	await sent(oneRobot(), { map, popfile: last?.id });
	clearCache();
	expect(await payOwedStars()).toEqual({ starRewards: 1 });
	expect(
		await NovusStarRewardModel.findOne({ mission: "" }).lean()
	).toMatchObject({ chest: "Legendary", map, steamId: A });
	expect(await payOwedStars()).toEqual({ starRewards: 0 });
});

test("a map's reward does not need a mission that no server plays", async () => {
	await mvmServer(app);
	const map = "mvm_coaltown";
	const missions = missionsOfMap(await missionRecords(), map).filter(
		({ tier }) => tier !== "other"
	);
	const popfile = "mvm_coaltown_review_test";
	await ServerMissionModel.create({
		bytes: 5,
		label: "Review Test",
		map,
		name: popfile,
		popfile: "pop\n\n",
		sha256: "a".repeat(64),
		source: "maker",
		tier: "normal",
		waves: 1,
	});
	await NovusMissionCompletionModel.insertMany([
		// Staff tried it out once: it has a page.
		older({ map, popfile, sessionId: "e".repeat(24), unranked: "cash" }),
		...missions.map(({ id }, i) =>
			older({
				map,
				popfile: id,
				sessionId: i.toString(16).padStart(24, "d"),
			})
		),
	]);
	clearCache();
	expect((await missionRecords()).has(popfile)).toBe(true);
	await payOwedStars();
	expect(
		await NovusStarRewardModel.findOne({ mission: "" }).lean()
	).toMatchObject({ chest: "Legendary", map, steamId: A });
});
