// A game sends its points up to 15 seconds after they were made: what a player
// did just before the end of a campaign or of the community goal counts.
import { expect, test } from "bun:test";

import {
	ChallengeSetModel,
	CommunityChallengeContributionModel,
	CommunityChallengeModel,
	CommunityChallengeWeekModel,
	GameCommunityLawModel,
	UserChallengeModel,
} from "@hype/db";
import { ChallengesSectionSchema } from "@hype/game-contract";

import {
	A,
	counters,
	credits,
	DAY,
	type Id,
	join,
	result,
	resultOf,
	sectionOf,
	seedChallenges,
	setupSuite,
	suite,
} from "./challenges-contracts.fixtures";

setupSuite();

const ago = (seconds: number) => new Date(Date.now() - seconds * 1000);

const endSet = (id: Id, seconds: number) =>
	ChallengeSetModel.updateOne(
		{ _id: id },
		{ $set: { expiresAt: ago(seconds) } }
	);

const stored = (id: string) => UserChallengeModel.findById(id).lean();

/** Sends points; gives the keys that did not count. */
async function ignored(values: Record<string, number>): Promise<string[]> {
	const answer = await result(counters(A, values));
	return resultOf<{ ignored: string[] }>(answer).ignored;
}

test("points from before the end of a campaign count after it", async () => {
	const userId = await join(A);
	const { set, u1, u2 } = await seedChallenges(userId, A);
	await endSet(set._id, 5);
	// The game's list is empty by now.
	const snap = await suite.sim.snapshot(A, { sections: ["challenges"] });
	expect(
		ChallengesSectionSchema.parse(sectionOf(snap, "challenges")).items
	).toEqual([]);

	// One message, as the game sends it: a next one starts after the end.
	expect(
		await ignored({ [`challenge:${u1}`]: 10, [`challenge:${u2}`]: 40 })
	).toEqual([]);
	expect((await stored(u2))?.progress).toBe(40);

	// The last points of a challenge finish it, and it pays.
	expect((await stored(u1))?.status).toBe("completed");
	expect(await credits(A)).toBe(500);
});

test("points from after the end of a campaign do not count", async () => {
	const userId = await join(A);
	const { set, u1 } = await seedChallenges(userId, A);
	await endSet(set._id, 60);
	const key = `challenge:${u1}`;
	expect(await ignored({ [key]: 10 })).toEqual([key]);
	expect((await stored(u1))?.progress ?? 0).toBe(0);
	expect(await credits(A)).toBe(0);
});

test("points from before the end of the community goal count after it", async () => {
	await join(A);
	const challenge = await CommunityChallengeModel.create({
		name: "Kill 100 robots",
		points: 100,
	});
	await GameCommunityLawModel.create({
		challengeId: challenge._id,
		filter: { v: 1 },
		module: "kill",
	});
	const week = await CommunityChallengeWeekModel.create({
		challengeId: challenge._id,
		expiresAt: new Date(Date.now() + DAY),
		goal: 100,
		week: 7,
	});
	await CommunityChallengeWeekModel.updateOne(
		{ _id: week._id },
		{ $set: { expiresAt: ago(5) } }
	);

	counters(A, { [`community:${week._id}`]: 30 });
	const { responses } = await suite.sim.flush();
	const part = await CommunityChallengeContributionModel.findOne({
		steamId: A,
	}).lean();
	expect(part?.points).toBe(30);
	expect(
		(await CommunityChallengeWeekModel.findById(week._id).lean())?.progress
	).toBe(30);
	// The game may show the next goal already: it reads its part again.
	const hot = responses[0]?.body?.hot[A];
	expect(hot?.["community.contribution"]).toBeUndefined();
});
