// A cart holds at most 100 items, also when two adds come in at once
// (titantf/titan#6533).
import { describe, expect, test } from "bun:test";

import { addToCart, getCartCount, setCartQuantity } from "./cart";
import { MAX_CART_UNITS } from "./constants";
import { makeItem, makeUser, race, setupTestDb } from "./test-helpers";

setupTestDb("cart-limit");

const FULL = { code: "CART_FULL", status: 409 };

describe("the most items a cart holds", () => {
	test("adds at once: only what fits goes in", async () => {
		const user = await makeUser();
		await addToCart(user, await makeItem(), MAX_CART_UNITS - 5);
		const more = await makeItem();

		const { failed, ok } = await race(4, () => addToCart(user, more, 5));
		expect(ok).toHaveLength(1);
		expect(failed).toMatchObject([FULL, FULL, FULL]);
		expect(await getCartCount(user)).toBe(MAX_CART_UNITS);
	});

	test("more of two different items at once: only one fits", async () => {
		const user = await makeUser();
		const items = [await makeItem(), await makeItem()];
		await addToCart(user, String(items[0]), 40);
		await addToCart(user, String(items[1]), 40);

		const { failed, ok } = await race(2, (i) =>
			setCartQuantity(user, String(items[i]), 60)
		);
		expect(ok).toHaveLength(1);
		expect(failed).toMatchObject([FULL]);
		expect(await getCartCount(user)).toBe(MAX_CART_UNITS);
	});

	test("adds at once that all fit all go in", async () => {
		const user = await makeUser();
		const item = await makeItem();
		const { ok } = await race(5, () => addToCart(user, item, 2));
		expect(ok).toHaveLength(5);
		expect(await getCartCount(user)).toBe(10);
	});
});
