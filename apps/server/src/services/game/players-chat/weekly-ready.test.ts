// "Your weekly reward is ready" after the Monday reset, when one fails.
import { expect, spyOn, test } from "bun:test";
import {
	GamePlaytimeDayModel,
	NotificationModel,
	ProfileModel,
} from "@hype/db";

import { makeUser, setupTestDb } from "../../commerce/test-helpers";
import { DAY_MS, daysBefore } from "./util";
import { notifyClaimableTiers } from "./weekly-claim";

setupTestDb("weekly_ready");

test("a notification that fails does not keep back the other players (#6486)", async () => {
	const now = new Date();
	const users = await Promise.all([makeUser(), makeUser(), makeUser()]);
	const profiles = await ProfileModel.find({ userId: { $in: users } }).lean();
	const seconds = 10 * 3600;
	await GamePlaytimeDayModel.create(
		profiles.map(({ steamId }) => ({
			day: daysBefore(now, 1),
			expiresAt: new Date(now.getTime() + 30 * DAY_MS),
			red: seconds,
			steamId,
			total: seconds,
		}))
	);
	const told = async () =>
		(
			await NotificationModel.distinct("recipientId", {
				type: "progression.weeklyReady",
			})
		).length;
	const spy = spyOn(NotificationModel, "create").mockImplementationOnce((() =>
		Promise.reject(new Error("no notice"))) as never);
	try {
		await expect(notifyClaimableTiers(now)).rejects.toThrow(
			"1 players were not told"
		);
	} finally {
		spy.mockRestore();
	}
	expect(await told()).toBe(2);

	// Another run tells only the player who was missed.
	expect(await notifyClaimableTiers(now)).toBe(1);
	expect(await told()).toBe(3);
	expect(await notifyClaimableTiers(now)).toBe(0);
});
