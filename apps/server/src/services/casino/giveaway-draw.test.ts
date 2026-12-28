// The job that draws giveaways whose time is up, when one of them fails.
import { beforeEach, describe, expect, spyOn, test } from "bun:test";
import { GiveawayModel, NotificationModel } from "@hype/db";

import { createGiveaway, drawExpiredGiveaways } from "./giveaway";
import { joinGiveaway } from "./giveaway-join";
import {
	clearCollections,
	inventoryOf,
	makeStakeItems,
	makeUser,
	setupTestDb,
} from "./test-helpers";

setupTestDb("giveaway_draw");
beforeEach(clearCollections);

describe("drawing giveaways whose time is up", () => {
	test("a giveaway that cannot be drawn does not hold up the others", async () => {
		const host = await makeUser();
		const player = await makeUser();
		const ids: string[] = [];
		for (const ago of [2000, 1000]) {
			// biome-ignore lint/performance/noAwaitInLoops: one giveaway after the other
			const items = await makeStakeItems(host, [300]);
			const g = await createGiveaway(host, {
				durationSec: 3600,
				itemIds: items,
				maxEntries: 0,
				message: "",
				title: "Free stuff",
			});
			await joinGiveaway(player, g.id);
			await GiveawayModel.updateOne(
				{ _id: g.id },
				{ $set: { endsAt: new Date(Date.now() - ago) } }
			);
			ids.push(g.id);
		}
		const statuses = async () => {
			const docs = await GiveawayModel.find({ _id: { $in: ids } }).lean();
			return ids.map((id) => docs.find((d) => String(d._id) === id)?.status);
		};
		// The one that ended first fails.
		const spy = spyOn(NotificationModel, "create").mockImplementationOnce((() =>
			Promise.reject(new Error("no notice"))) as never);
		try {
			await expect(drawExpiredGiveaways()).rejects.toThrow(ids[0]);
		} finally {
			spy.mockRestore();
		}
		expect(await statuses()).toEqual(["active", "ended"]);
		expect(await inventoryOf(player.userId)).toHaveLength(1);
		// The next run gives the other one.
		expect(await drawExpiredGiveaways()).toHaveLength(1);
		expect(await statuses()).toEqual(["ended", "ended"]);
		expect(await inventoryOf(player.userId)).toHaveLength(2);
	});
});
