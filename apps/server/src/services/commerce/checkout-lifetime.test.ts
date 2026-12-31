// A member with lifetime Titan+ cannot start a card subscription: it would
// renew every month and add nothing. Nor can one whose card subscription
// already renews: they would pay twice. Every other card checkout stays open.
import { describe, expect, test } from "bun:test";
import {
	CheckoutIntentModel,
	mongoose,
	PLUS_LIFETIME,
	PlusSubscriptionModel,
} from "@hype/db";

import { type PolarCheckoutParams, startCheckout } from "./checkout";
import { plusStatus } from "./plus";
import { makeUser, type Oid, setupTestDb } from "./test-helpers";

setupTestDb("checkout_lifetime");

const IDS = { gems: "prod_gems", titanPlus: "prod_plus" };
const DAY_MS = 86_400_000;

/** Fake Polar: records the params and returns a fresh checkout id. */
function fakePolar() {
	const calls: PolarCheckoutParams[] = [];
	const create = (params: PolarCheckoutParams) => {
		calls.push(params);
		const id = `co_${new mongoose.Types.ObjectId().toHexString()}`;
		return Promise.resolve({ id, url: `https://polar.test/${id}` });
	};
	return { calls, create };
}

describe("card checkout with lifetime Titan+", () => {
	test("Titan+ is refused before Polar is asked; gems still work", async () => {
		const userId = await makeUser({}, { plusUntil: PLUS_LIFETIME });
		const polar = fakePolar();
		const start = (slug: "gem-pack" | "titan-plus") =>
			startCheckout({ slug, userId: String(userId) }, IDS, polar.create);
		await expect(start("titan-plus")).rejects.toMatchObject({
			code: "PLUS_LIFETIME",
		});
		expect(polar.calls).toHaveLength(0);
		expect(await CheckoutIntentModel.countDocuments({ userId })).toBe(0);
		await start("gem-pack");
		expect(polar.calls).toHaveLength(1);
	});

	test("a member whose Titan+ ends, and a player without it, can subscribe", async () => {
		const members: Oid[] = [
			await makeUser({}, { plusUntil: new Date(Date.now() + DAY_MS) }),
			await makeUser(),
		];
		const polar = fakePolar();
		await Promise.all(
			members.map((userId) =>
				startCheckout(
					{ slug: "titan-plus", userId: String(userId) },
					IDS,
					polar.create
				)
			)
		);
		expect(polar.calls).toHaveLength(2);
	});
});

describe("card checkout with a card subscription (#4320)", () => {
	/** A player whose card subscription looks like `fields`. */
	const subscriber = async (fields: Record<string, unknown> = {}) => {
		const userId = await makeUser();
		await PlusSubscriptionModel.create({
			currentPeriodEnd: new Date(Date.now() + DAY_MS),
			polarSubscriptionId: `sub_${String(userId)}`,
			status: "active",
			userId,
			...fields,
		});
		return String(userId);
	};

	test("a second one is refused before Polar is asked; gems still work", async () => {
		const userId = await subscriber();
		const polar = fakePolar();
		await expect(
			startCheckout({ slug: "titan-plus", userId }, IDS, polar.create)
		).rejects.toMatchObject({ code: "PLUS_SUBSCRIBED", status: 409 });
		expect(polar.calls).toHaveLength(0);
		expect(await CheckoutIntentModel.countDocuments({ userId })).toBe(0);
		// The Titan+ page reads this and offers no second one.
		expect((await plusStatus(userId)).renewing).toBe(true);
		await startCheckout({ slug: "gem-pack", userId }, IDS, polar.create);
		expect(polar.calls).toHaveLength(1);
	});

	test("one with a refused renewal stands in the way until it is cancelled", async () => {
		const userId = await subscriber({ status: "past_due" });
		const polar = fakePolar();
		const start = () =>
			startCheckout({ slug: "titan-plus", userId }, IDS, polar.create);
		await expect(start()).rejects.toMatchObject({
			code: "PLUS_PAYMENT_FAILED",
			status: 409,
		});
		expect(polar.calls).toHaveLength(0);
		expect(await plusStatus(userId)).toMatchObject({
			paymentFailed: true,
			renewing: false,
		});
		await PlusSubscriptionModel.updateOne(
			{ userId },
			{ $set: { cancelAtPeriodEnd: true } }
		);
		await start();
		expect(polar.calls).toHaveLength(1);
		expect((await plusStatus(userId)).paymentFailed).toBe(false);
	});

	test("one that renews counts before one with a refused renewal", async () => {
		const userId = await subscriber({ status: "past_due" });
		await PlusSubscriptionModel.create({
			currentPeriodEnd: new Date(Date.now() + DAY_MS),
			polarSubscriptionId: `sub_2_${userId}`,
			status: "active",
			userId,
		});
		expect(await plusStatus(userId)).toMatchObject({
			paymentFailed: false,
			renewing: true,
		});
	});

	test("one that is set to end, taken back or over does not stand in the way", async () => {
		const players = [
			await subscriber({ cancelAtPeriodEnd: true }),
			await subscriber({ revokedAt: new Date(), status: "revoked" }),
			await subscriber({ currentPeriodEnd: new Date(Date.now() - DAY_MS) }),
			await subscriber({
				currentPeriodEnd: new Date(Date.now() - DAY_MS),
				status: "past_due",
			}),
		];
		const polar = fakePolar();
		await Promise.all(
			players.map((userId) =>
				startCheckout({ slug: "titan-plus", userId }, IDS, polar.create)
			)
		);
		expect(polar.calls).toHaveLength(4);
		const states = await Promise.all(players.map((id) => plusStatus(id)));
		expect(states.some((s) => s.renewing || s.paymentFailed)).toBe(false);
	});
});
