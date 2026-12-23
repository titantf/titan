// In-game bans and trading: `admin.ban` cancels the target's pending trade
// offers in both directions, in the event transaction (so a duplicate
// delivery cancels and logs once).
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { NotificationModel, ServerLogModel, TradeOfferModel } from "@hype/db";

import type { App } from "../../../app";
import {
	banPayload,
	MOD,
	OTHER,
	PLAYER,
	resetServerAdmin,
	setupServerAdmin,
	staffed,
	userIdOf,
} from "./testing";

/** Admin XP pay notes (services/admin-xp) are logged beside the ban. */
const ADMIN_XP_LINE = / team XP: /;

let app: App;

beforeAll(async () => {
	app = await setupServerAdmin();
}, 120_000);

beforeEach(async () => {
	await resetServerAdmin();
});

describe("admin.ban and trade offers", () => {
	test("the target's pending trade offers are cancelled in both directions, once", async () => {
		const sim = await staffed(app);
		sim.connect(OTHER, "Friend");
		await sim.flush();
		const [targetId, otherId] = await Promise.all([
			userIdOf(PLAYER),
			userIdOf(OTHER),
		]);
		const [sent, received, unrelated] = await TradeOfferModel.create([
			{ money: 100, partnerId: otherId, senderId: targetId },
			{ money: 100, partnerId: targetId, senderId: otherId },
			{ money: 100, partnerId: await userIdOf(MOD), senderId: otherId },
		]);
		sim.emit("admin.ban", MOD, banPayload());
		await sim.flush({ duplicate: true });
		const statusOf = async (offer: typeof sent) =>
			(await TradeOfferModel.findById(offer?._id).lean())?.status;
		expect(await statusOf(sent)).toBe("cancelled");
		expect(await statusOf(received)).toBe("cancelled");
		expect(await statusOf(unrelated)).toBe("pending");
		const logs = await ServerLogModel.find({
			message: { $not: ADMIN_XP_LINE },
			steamId: MOD,
		}).lean();
		expect(logs).toHaveLength(1);
		expect(logs[0]?.message).toContain("[closed: 2 trade offers]");
		expect(
			await NotificationModel.countDocuments({ type: "trade.cancelled" })
		).toBe(2);
	});
});
