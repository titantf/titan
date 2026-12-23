// Challenge packs that pay Titan Plus: the months are added once per account
// when the pack is done, with the set bonus notice and a notification; a pack
// finished again after staff add a challenge does not pay twice. Shared setup
// in challenges-contracts.fixtures.ts.
import { describe, expect, test } from "bun:test";

import {
	ChallengeModel,
	ChallengeSetModel,
	NotificationModel,
	PLUS_MONTH_MS,
	ProfileModel,
	UserChallengeModel,
} from "@hype/db";

import {
	A,
	counters,
	DAY,
	dataOf,
	join,
	seedChallenges,
	setupSuite,
	suite,
} from "./challenges-contracts.fixtures";

setupSuite();

describe("challenge packs with Titan Plus", () => {
	test("a pack with Titan Plus pays it once, with the set bonus", async () => {
		const userId = await join(A);
		const { set, u1, u2 } = await seedChallenges(userId, A);
		await ChallengeSetModel.updateOne(
			{ _id: set._id },
			{ $set: { name: "Smissmas 2026", plusMonths: 12 } }
		);
		const before = Date.now();
		counters(A, { [`challenge:${u1}`]: 50 });
		await suite.sim.flush();
		// One of two done: no Plus yet.
		let profile = await ProfileModel.findOne(
			{ userId },
			{ plusUntil: 1 }
		).lean();
		expect(profile?.plusUntil ?? null).toBeNull();
		counters(A, { [`challenge:${u2}`]: 1000 });
		const out = await suite.sim.flush();
		const notice = out.responses[0]?.body?.notices.find(
			(n) => n.kind === "challenges.completed"
		);
		const bonus = dataOf<{
			set: { rewards: { label: string; quality: string }[] } | null;
		}>(notice).set;
		expect(bonus?.rewards).toContainEqual({
			label: "1 year of Titan+",
			quality: "Unique",
		});
		profile = await ProfileModel.findOne({ userId }, { plusUntil: 1 }).lean();
		const until = profile?.plusUntil?.getTime() ?? 0;
		expect(until).toBeGreaterThanOrEqual(before + 12 * PLUS_MONTH_MS);
		expect(until).toBeLessThanOrEqual(Date.now() + 12 * PLUS_MONTH_MS);
		const notes = await NotificationModel.find({
			recipientId: userId,
			title: "Titan+ added",
		}).lean();
		expect(notes).toHaveLength(1);
		expect(notes[0]?.message).toContain(
			"Completing the Smissmas 2026 campaign contract gave you 1 year of Titan+."
		);

		// Staff add a challenge; finishing it completes the set again, but the
		// Plus is not paid twice.
		const [extra] = await ChallengeModel.insertMany([
			{
				lawModuleId: (await ChallengeModel.findOne({ setId: set._id }).lean())
					?.lawModuleId,
				name: "Gamma Extra",
				points: 5,
				setId: set._id,
				unlockAt: new Date(Date.now() - DAY),
			},
		]);
		const [row] = await UserChallengeModel.insertMany([
			{ challengeId: extra?._id, setId: set._id, steamId: A, userId },
		]);
		counters(A, { [`challenge:${String(row?._id)}`]: 5 });
		await suite.sim.flush();
		expect((await UserChallengeModel.findById(row?._id).lean())?.status).toBe(
			"completed"
		);
		profile = await ProfileModel.findOne({ userId }, { plusUntil: 1 }).lean();
		expect(profile?.plusUntil?.getTime()).toBe(until);
		expect(
			await NotificationModel.countDocuments({
				recipientId: userId,
				title: "Titan+ added",
			})
		).toBe(1);
	});
});
