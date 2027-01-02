// An MvM mission that gets a new file name (#3682): runs and rewards saved with
// the old one still count, so nothing is paid a second time.
import {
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
	StoreItemModel,
} from "@hype/db";

import type { App } from "../../../app";
import {
	A,
	complete,
	FIELD,
	mvmServer,
	playWaves,
	run,
	WAVES,
	xpOf,
} from "../testing/mvm";
import { clearGameDb, setupGameTests } from "../testing/setup";
import type { SimServer } from "../testing/sim";
import { payOwedStars } from "./mvm-star-rewards";

const DAY_MS = 86_400_000;
const MONGO_ID = 24;
const MAP = "mvm_alps";
/** One star: its star times are those of any mission with one wave. */
const SLOW = 2400;
const WAS = "mvm_alps_solo_one_mann_army";
const NOW = "mvm_alps_int_solo_one_mann_army";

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

/**
 * A and B finish the mission under a name; the XP A got. The credits are too
 * few and the run too slow for a bonus, so it is the XP of new best times alone.
 */
async function finish(sim: SimServer, sessionKey: string, popfile: string) {
	await GameRateWindowModel.deleteMany({});
	const before = await xpOf(A);
	await playWaves(sim, sessionKey);
	const result = await run(
		sim,
		"mvm.mission.complete",
		complete(sessionKey, {
			creditsAcquired: 700,
			durationSec: SLOW,
			map: MAP,
			popfile,
		})
	);
	const { best } = result as unknown as { best: number | null };
	return { best, xp: (await xpOf(A)) - before };
}

/** A saved ranked run of A, `days` ago. */
const saved = (popfile: string, stars: number, days: number) =>
	NovusMissionCompletionModel.insertMany([
		{
			...FIELD,
			bonusXp: 0,
			completedAt: new Date(Date.now() - days * DAY_MS),
			map: MAP,
			popfile,
			sessionId: String(days).padStart(MONGO_ID, "c"),
			stars,
			steamId: A,
			time: 2000,
			unranked: "",
			waves: WAVES,
			wavesPlayed: WAVES,
		},
	]);

const starsOfA = async () =>
	(
		await NovusStarRewardModel.find({ steamId: A }).sort({ star: 1 }).lean()
	).map(({ mission, star }) => [mission, star]);

describe("a mission with a new name", () => {
	test("keeps its best times, and the first time pays once", async () => {
		const sim = await mvmServer(app);
		const one = await finish(sim, "session-one", WAS);
		expect(one).toEqual({ best: null, xp: 500 });
		const two = await finish(sim, "session-two", NOW);
		expect(two.best).toBeGreaterThan(0);
		expect(two.xp).toBe(0);
	});

	test("pays only the stars it did not pay under its old name", async () => {
		await mvmServer(app);
		await StoreItemModel.create({
			legacyId: 2516,
			name: "Rare Chest",
			quality: "rare",
			type: "chest",
		});
		await saved(WAS, 3, 2);
		await NovusStarRewardModel.create(
			[2, 3].map((star) => ({
				chest: "Common",
				map: MAP,
				mission: WAS,
				paidAt: new Date(),
				star,
				steamId: A,
			}))
		);
		expect(await payOwedStars()).toEqual({ starRewards: 0 });
		await saved(NOW, 4, 1);
		expect(await payOwedStars()).toEqual({ starRewards: 1 });
		expect(await payOwedStars()).toEqual({ starRewards: 0 });
		expect(await starsOfA()).toEqual([
			[WAS, 2],
			[WAS, 3],
			[NOW, 4],
		]);
	});
});
