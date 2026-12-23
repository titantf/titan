// The healing and critical damage goals of the weekly community challenge
// (#360), against the local replica set (throwaway database).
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
	CommunityChallengeModel,
	CommunityChallengeWeekModel,
	GameCommunityLawModel,
	mongoose,
} from "@hype/db";
import { LawFilterSchema } from "@hype/game-contract";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { setGameVersion } from "../servers/game";
import { refreshCommunityChallenge } from "./community";
import {
	COMMUNITY_GOALS,
	CRIT_SINCE_BUILD,
	ensureCommunityPool,
} from "./community-pool";

const HEAL = "Heal 3M health";
const CRIT = "Deal 5M critical damage";

setDefaultTimeout(60_000);

const publish = (build: number, buildName = `plugins-v3.2.0.${build}`) =>
	setGameVersion({
		build,
		buildName,
		commit: "a".repeat(40),
		major: 3,
		minor: 2,
		required: false,
		revision: 0,
	});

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
		Object.values(mongoose.models).map((m) => m.collection.deleteMany({}))
	);
});

describe("ensureCommunityPool", () => {
	test("every goal has a filter the game can read", () => {
		for (const goal of COMMUNITY_GOALS) {
			expect(LawFilterSchema.parse(goal.filter)).toEqual(goal.filter);
		}
	});

	test("adds each goal with its law once and keeps staff changes", async () => {
		await publish(CRIT_SINCE_BUILD);
		expect(await ensureCommunityPool()).toEqual({
			created: [HEAL, CRIT],
			waiting: [],
		});
		const crit = await CommunityChallengeModel.findOne({ name: CRIT }).lean();
		expect(crit).toMatchObject({ disabled: false, points: 5_000_000 });
		expect(
			await GameCommunityLawModel.findOne({ challengeId: crit?._id }).lean()
		).toMatchObject({ filter: { crit: true, v: 1 }, module: "damage" });

		await CommunityChallengeModel.updateOne(
			{ name: HEAL },
			{ $set: { disabled: true, name: "Heal the team", points: 10 } }
		);
		expect(await ensureCommunityPool()).toEqual({ created: [], waiting: [] });
		expect(await CommunityChallengeModel.countDocuments()).toBe(2);
		expect(await GameCommunityLawModel.countDocuments()).toBe(2);
		expect(
			await CommunityChallengeModel.findOne({ name: "Heal the team" }).lean()
		).toMatchObject({ disabled: true, points: 10 });
	});

	test("critical damage waits for a plugin release that counts it", async () => {
		// The build number from before the releases was higher.
		await publish(1696, "");
		expect(await ensureCommunityPool()).toEqual({
			created: [HEAL],
			waiting: [CRIT],
		});
		await publish(CRIT_SINCE_BUILD - 1);
		expect((await ensureCommunityPool()).waiting).toEqual([CRIT]);
		await publish(CRIT_SINCE_BUILD);
		expect((await ensureCommunityPool()).created).toEqual([CRIT]);
	});

	test("a new week can pick them", async () => {
		await ensureCommunityPool();
		expect((await refreshCommunityChallenge()).created).toBe(true);
		const week = await CommunityChallengeWeekModel.findOne().lean();
		expect(week).toMatchObject({ goal: 3_000_000, rewardsByPlace: true });
	});
});
