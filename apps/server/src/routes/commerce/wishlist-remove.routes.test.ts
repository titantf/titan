// Clearing a long wishlist over HTTP (#5379): one call for each item taken off.
import { expect, test } from "bun:test";
import type { WishIds } from "@hype/contracts/wishlist";
import { mongoose } from "@hype/db";

import {
	makeItem,
	makeUser,
	type Oid,
	setupTestDb,
	testDbUrl,
} from "../../services/commerce/test-helpers";
import { invalidateStoreCatalog } from "../../services/inventory/catalog-cache";
import { clearCache } from "../../services/stats/cache";

// The server modules connect to DATABASE_URL on import.
process.env.DATABASE_URL = testDbUrl("wishlist-remove");
process.env.JOBS_ENABLED = "false";
const { call, json } = await import("./hub-test-app");

setupTestDb("wishlist-remove");

const add = (as: Oid, id: string) =>
	call("PUT", `/wishlist/items/${id}`, { as });

test("a long list can be cleared in a minute", async () => {
	const ana = await makeUser();
	const hat = await makeItem({ name: "Wished Hat", price: 500 });
	const coat = await makeItem({ name: "Wished Coat", price: 500 });
	clearCache("items:catalog");
	invalidateStoreCatalog();
	expect((await add(ana, hat)).status).toBe(200);

	const ids = Array.from({ length: 99 }, () =>
		String(new mongoose.Types.ObjectId())
	);
	const taken = await Promise.all(
		[hat, ...ids].map((id) =>
			call("DELETE", `/wishlist/items/${id}`, { as: ana })
		)
	);
	expect(taken.filter((res) => res.status !== 200)).toHaveLength(0);
	const left = await json<WishIds>(
		await call("GET", "/wishlist/ids", { as: ana })
	);
	expect(left.ids).toEqual([]);
	// Taking items off does not use up the limit for adding them.
	expect((await add(ana, coat)).status).toBe(200);
});
