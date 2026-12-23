// A player who never tracked anything has an empty list (#1419): no Team
// Contract, and none of the challenge pins carried over from the old site.
import { describe, expect, test } from "bun:test";
import { PlayerTrackingModel, UserChallengeModel } from "@hype/db";
import { TrackingSectionSchema } from "@hype/game-contract";

import {
	A,
	emit,
	join,
	sectionOf,
	seedChallenges,
	setupSuite,
	suite,
} from "./challenges-contracts.fixtures";

setupSuite();

const tracked = async () =>
	TrackingSectionSchema.parse(
		sectionOf(
			await suite.sim.snapshot(A, { sections: ["tracking"] }),
			"tracking"
		)
	).items;

describe("tracked list of a player who never tracked", () => {
	test("is empty, also with an old pin", async () => {
		const userId = await join(A);
		const { u1 } = await seedChallenges(userId, A);
		await UserChallengeModel.updateOne({ _id: u1 }, { $set: { pinned: true } });
		expect(await tracked()).toEqual([]);
		expect(await PlayerTrackingModel.countDocuments({ userId })).toBe(0);
	});

	test("holds only what the player then tracks", async () => {
		const userId = await join(A);
		const { u1, u2 } = await seedChallenges(userId, A);
		await UserChallengeModel.updateOne({ _id: u1 }, { $set: { pinned: true } });
		const done = await emit("challenges.pin", A, {
			pinned: true,
			userChallengeId: u2,
		});
		expect(done.result?.status).toBe("applied");
		expect(await tracked()).toEqual([{ id: u2, kind: "challenge" }]);
	});
});
