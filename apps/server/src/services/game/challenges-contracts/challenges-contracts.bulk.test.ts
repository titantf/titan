// challenges-contracts, batched writes (#41): `challenge:` counters on
// several challenges write their progress in one bulkWrite, and a completion
// in the same batch still lands. Shared setup in
// challenges-contracts.fixtures.ts.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_challenges-contracts?replicaSet=rs0 \
//      bun test src/services/game/challenges-contracts
import { describe, expect, spyOn, test } from "bun:test";

import { ChallengeSetModel, ProfileModel, UserChallengeModel } from "@hype/db";

import { stepsDuring, timesOf } from "../testing/steps";
import {
	A,
	counters,
	credits,
	join,
	seedChallenges,
	setupSuite,
	suite,
} from "./challenges-contracts.fixtures";

setupSuite();

describe("challenge progress writes", () => {
	test("counters on several challenges write progress in one bulkWrite (#41)", async () => {
		const userId = await join(A);
		const { u1, u2 } = await seedChallenges(userId, A);
		const bulk = spyOn(UserChallengeModel, "bulkWrite");
		const single = spyOn(UserChallengeModel, "updateOne");
		counters(A, { [`challenge:${u1}`]: 3, [`challenge:${u2}`]: 400 });
		await suite.sim.flush();
		expect(bulk).toHaveBeenCalledTimes(1);
		expect(bulk.mock.calls[0]?.[0]).toHaveLength(2);
		expect(single).not.toHaveBeenCalled();
		bulk.mockRestore();
		single.mockRestore();
		expect((await UserChallengeModel.findById(u1).lean())?.progress).toBe(3);
		expect((await UserChallengeModel.findById(u2).lean())?.progress).toBe(400);
	});

	test("a completion in the same batch still lands next to bulk progress writes (#41)", async () => {
		const userId = await join(A);
		const { u1, u2 } = await seedChallenges(userId, A);
		counters(A, { [`challenge:${u1}`]: 50, [`challenge:${u2}`]: 400 });
		await suite.sim.flush();
		const done = await UserChallengeModel.findById(u1).lean();
		expect(done?.status).toBe("completed");
		expect(done?.progress).toBe(10);
		const open = await UserChallengeModel.findById(u2).lean();
		expect(open?.status).toBe("active");
		expect(open?.progress).toBe(400);
		expect(await credits(A)).toBe(500);
	});

	test("a completion waits for no other challenge and counts its pack in one read (#4611)", async () => {
		const userId = await join(A);
		const { set, u1, u2 } = await seedChallenges(userId, A);
		counters(A, { [`challenge:${u2}`]: 400, [`challenge:${u1}`]: 50 });
		const first = await stepsDuring(() => suite.sim.flush());
		expect(timesOf(first, "user_challenges.bulkWrite")).toBe(1);
		expect(timesOf(first, "challenges.countDocuments")).toBe(0);
		expect((await UserChallengeModel.findById(u2).lean())?.progress).toBe(400);

		// A pack without a bonus: its steps are not read for one.
		await ChallengeSetModel.updateOne(
			{ _id: set._id },
			{ $set: { rewardRequirement: -1 } }
		);
		counters(A, { [`challenge:${u2}`]: 600 });
		const second = await stepsDuring(() => suite.sim.flush());
		expect((await UserChallengeModel.findById(u2).lean())?.status).toBe(
			"completed"
		);
		expect(timesOf(second, "challenges.find")).toBe(
			timesOf(first, "challenges.find") - 1
		);
		const profile = await ProfileModel.findOne({ steamId: A }).lean();
		expect(profile?.gems ?? 0).toBe(0);
	});

	test("both challenges done in one report pay the pack's bonus once (#4611)", async () => {
		const userId = await join(A);
		const { u1, u2 } = await seedChallenges(userId, A);
		counters(A, { [`challenge:${u1}`]: 50, [`challenge:${u2}`]: 1000 });
		await suite.sim.flush({ duplicate: true });
		expect(
			await UserChallengeModel.countDocuments({ status: "completed" })
		).toBe(2);
		const profile = await ProfileModel.findOne({ steamId: A }).lean();
		expect(profile?.gems).toBe(25);
		expect(await credits(A)).toBe(500);
	});
});
