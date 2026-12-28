// A member with lifetime Titan+ cannot start a card subscription: it would
// renew every month and add nothing. Every other card checkout stays open.
import { describe, expect, test } from "bun:test";
import { CheckoutIntentModel, mongoose, PLUS_LIFETIME } from "@hype/db";

import { type PolarCheckoutParams, startCheckout } from "./checkout";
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
