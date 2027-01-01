// The job that ends the votes on weapon changes, when one of them fails.
import { expect, spyOn, test } from "bun:test";
import { BalanceSuggestionModel, NotificationModel } from "@hype/db";

import { makeUser, setupTestDb } from "../commerce/test-helpers";
import { closeBalanceVotes } from "./suggestion-decisions";

setupTestDb("balance_close_votes");

test("a vote that cannot be closed does not hold up the votes after it (#6483)", async () => {
	const ids: string[] = [];
	for (const ago of [2000, 1000]) {
		// biome-ignore lint/performance/noAwaitInLoops: one suggestion after the other
		const userId = await makeUser();
		const doc = await BalanceSuggestionModel.create({
			closesAt: new Date(Date.now() - ago),
			list: "x1000",
			openKey: String(userId),
			userId,
			weaponId: "tf_weapon_bat",
		});
		ids.push(String(doc._id));
	}
	const statuses = async () => {
		const docs = await BalanceSuggestionModel.find({
			_id: { $in: ids },
		}).lean();
		return ids.map((id) => docs.find((d) => String(d._id) === id)?.status);
	};
	// The one that ended first cannot tell its author.
	const spy = spyOn(NotificationModel, "create").mockImplementationOnce((() =>
		Promise.reject(new Error("no notice"))) as never);
	try {
		await expect(closeBalanceVotes()).rejects.toThrow(
			"1 votes on weapon changes could not be closed"
		);
	} finally {
		spy.mockRestore();
	}
	expect(await statuses()).toEqual(["open", "failed"]);

	// The next run closes the one that is left.
	expect(await closeBalanceVotes()).toEqual({ closed: 1 });
	expect(await statuses()).toEqual(["failed", "failed"]);
	expect(
		await NotificationModel.countDocuments({ type: "balance.suggestion" })
	).toBe(2);
});
