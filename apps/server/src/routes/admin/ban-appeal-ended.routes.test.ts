// Open ban appeals whose ban is over before staff decided (#5399): the hourly
// sweep of the ban reviews answers them, whatever ended the ban.
import { beforeAll, describe, expect, test } from "bun:test";
import {
	BanAppealMessageModel,
	BanAppealModel,
	BanModel,
	BanReviewModel,
	NotificationModel,
	UserModel,
} from "@hype/db";

import { loadParityAdminSuite } from "./parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();
const { sweepBanReviews } = await import(
	"../../services/admin/ban-review-sweep"
);
const { createBanAppeal } = await import("../../services/support/ban-appeals");

const DAY = 24 * 3_600_000;

beforeAll(async () => {
	await BanReviewModel.init();
}, 60_000);

/** A player banned for `expiresInDays`, with an open appeal. */
async function appellant(expiresInDays: number) {
	const player = await makeUser("user");
	const res = await call("POST", `/api/admin/users/${player.id}/ban`, {
		body: { expiresInDays, reason: "aimbot in a ranked match" },
		user: staff.mod,
	});
	expect(res.status).toBe(200);
	const { number } = await createBanAppeal(
		{
			name: player.name,
			role: "user",
			steamId: player.steamId,
			userId: player.id,
		},
		"I was not cheating, please check the demo."
	);
	return { number, player };
}

async function answerOf(number: number) {
	const appeal = await BanAppealModel.findOne({ number }).lean();
	const replies = await BanAppealMessageModel.find({
		appealId: appeal?._id,
	}).lean();
	return { answers: replies.map((r) => r.message), status: appeal?.status };
}

describe("the sweep", () => {
	test("answers an open appeal once no ban is left, and only then", async () => {
		const ranOut = await appellant(2);
		const stillBanned = await appellant(60);
		// Lifted without an answer, and its vote is over: stuck from the past.
		const stuck = await appellant(60);
		await BanModel.updateMany(
			{ steamId: stuck.player.steamId },
			{ $set: { revokedAt: new Date() } }
		);
		await UserModel.updateOne(
			{ _id: stuck.player.id },
			{ $set: { banned: false } }
		);
		await BanReviewModel.deleteMany({ userId: stuck.player.id });

		const later = new Date(Date.now() + 3 * DAY);
		expect((await sweepBanReviews(later)).appeals).toBe(2);
		const ended = {
			answers: ["Your ban ended before staff decided on your appeal."],
			status: "accepted" as const,
		};
		expect(await answerOf(ranOut.number)).toEqual(ended);
		expect(await answerOf(stuck.number)).toEqual(ended);
		expect(await answerOf(stillBanned.number)).toEqual({
			answers: [],
			status: "new",
		});
		expect(
			await NotificationModel.countDocuments({
				recipientId: ranOut.player.id,
				type: "ban-appeal.decided",
			})
		).toBe(1);
		expect((await sweepBanReviews(later)).appeals).toBe(0);

		// Staff open one of them again: it stays open for them.
		await BanAppealModel.updateOne(
			{ number: ranOut.number },
			{ $set: { decidedAt: null, status: "reviewing" } }
		);
		expect((await sweepBanReviews(later)).appeals).toBe(0);
		expect((await answerOf(ranOut.number)).status).toBe("reviewing");
	});
});
