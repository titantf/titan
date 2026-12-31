// The XP of a campaign on a server with boosts (#5085): a goal and the bonus of
// the set pay the XP they show, while XP from playing keeps its boosts. Before,
// a goal of 150,000 XP gave up to 301 levels at once.
import { beforeAll, beforeEach, expect, test } from "bun:test";
import {
	ChallengeRewardModel,
	ChallengeSetRewardModel,
	GamePresenceModel,
	ProfileModel,
	StoreItemModel,
	UserChallengeModel,
} from "@hype/db";

import { LEVEL_CURVE } from "../../core/level";
import { levelForScore } from "../core/rewards";
import { clearBoostCache } from "../economy/boosts";
import { setupGameTests } from "../testing/setup";
import {
	A,
	counters,
	join,
	seedChallenges,
	setupSuite,
	suite,
} from "./challenges-contracts.fixtures";

const XP_ITEM = 2302;
const GOAL_XP = 150_000;
const BONUS_XP = 375_000;
const HOUR_MS = 3_600_000;

setupSuite();

beforeAll(async () => {
	await setupGameTests([], { rewardPlugins: true });
}, 120_000);

beforeEach(clearBoostCache);

const scoreOf = async () =>
	(await ProfileModel.findOne({ steamId: A }).lean())?.score ?? 0;

/** The XP `run` gives the player. */
async function gained(run: () => unknown): Promise<number> {
	const before = await scoreOf();
	await run();
	await suite.sim.flush();
	return (await scoreOf()) - before;
}

/** The last point of a goal the player holds. */
async function finish(id: string, goal: number) {
	await UserChallengeModel.updateOne(
		{ _id: id },
		{ $set: { progress: goal - 1 } }
	);
	counters(A, { [`challenge:${id}`]: 1 });
}

test("150,000 XP of a goal is 7 levels, also after hours of play", async () => {
	const userId = await join(A);
	const { set, u1, u2 } = await seedChallenges(userId, A);
	const xp = await StoreItemModel.findOne({ legacyId: XP_ITEM }).lean();
	const goal = await UserChallengeModel.findById(u1).lean();
	await ChallengeRewardModel.create({
		challengeId: goal?.challengeId,
		itemId: xp?._id,
		quantity: GOAL_XP,
	});
	await ChallengeSetRewardModel.create({
		itemId: xp?._id,
		quantity: BONUS_XP,
		setId: set._id,
	});
	await GamePresenceModel.updateOne(
		{ steamId: A },
		{ $set: { startedAt: new Date(Date.now() - 7 * HOUR_MS) } }
	);
	// Past the short first levels: from here each one takes 20,000 XP.
	await ProfileModel.updateOne(
		{ steamId: A },
		{ $set: { score: LEVEL_CURVE.linearUntil } }
	);

	const start = levelForScore(await scoreOf()).level;
	expect(await gained(() => finish(u1, 10))).toBe(GOAL_XP);
	expect(levelForScore(await scoreOf()).level - start).toBe(7);
	// The second goal pays no XP itself: this is the bonus of the set.
	expect(await gained(() => finish(u2, 1000))).toBe(BONUS_XP);

	// The boosts are on: 20 XP for a kill pays more than 20.
	expect(
		await gained(() => {
			suite.sim.counter(A, "xp:kill", 20_000);
			suite.sim.flushCounters(A);
		})
	).toBeGreaterThan(20);
});
