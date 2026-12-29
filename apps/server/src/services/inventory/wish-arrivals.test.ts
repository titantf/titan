// An item leaves the wishlist when its player gets it, whichever way (#4987),
// on a real database: bought, traded or won, and never when the copy did not
// arrive. Run: cd apps/server && bun test src/services/inventory/wish-arrivals.test.ts
import { beforeEach, describe, expect, test } from "bun:test";
import { mongoose, StoreFavouriteModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import {
	makeItem,
	makeUser,
	type Oid,
	profileOf,
	setupTestDb,
	testDbUrl,
} from "../commerce/test-helpers";

process.env.DATABASE_URL = testDbUrl("wish-arrivals");
process.env.JOBS_ENABLED = "false";
const { handOver } = await import("./item-gateway");
const { awardHeld, holdFromInventory, returnHeld } = await import(
	"./item-gateway-hold"
);
const { grantItems } = await import("./testing");
const { itemsByPlayer } = await import("./wish-arrivals");

setupTestDb("wish-arrivals");

let hat = "";
let coat = "";

beforeEach(async () => {
	[hat, coat] = await Promise.all([
		makeItem({ name: "Wished Hat", price: 500 }),
		makeItem({ name: "Wished Coat", price: 500 }),
	]);
});

/** A player who wishes for the hat and the coat. */
async function wisher() {
	const userId = await makeUser();
	await StoreFavouriteModel.create([
		{ itemId: hat, userId },
		{ itemId: coat, userId },
	]);
	return { steamId: String((await profileOf(userId))?.steamId), userId };
}

const wishesOf = async (userId: Oid) =>
	(await StoreFavouriteModel.find({ userId }).lean())
		.map((row) => String(row.itemId))
		.sort();
const both = () => [hat, coat].sort();
const newId = () => new mongoose.Types.ObjectId();

describe("an item leaves the list of who gets it", () => {
	test("given: only that item, and only from that list", async () => {
		const [ana, ben] = [await wisher(), await wisher()];
		await grantItems(ana, hat, 2);
		expect(await wishesOf(ana.userId)).toEqual([coat]);
		expect(await wishesOf(ben.userId)).toEqual(both());
	});

	test("traded: the new owner's, not the giver's", async () => {
		const [ana, ben] = [await wisher(), await wisher()];
		const [copy] = await grantItems(ben, hat);
		// Ben gives the one copy away and wishes for it again.
		await StoreFavouriteModel.create({ itemId: hat, userId: ben.userId });
		await withTransaction((session) =>
			handOver(
				String(copy),
				ben.userId,
				ana,
				{ event: "traded", ref: { id: newId(), type: "TradeOffer" } },
				session
			)
		);
		expect(await wishesOf(ana.userId)).toEqual([coat]);
		expect(await wishesOf(ben.userId)).toEqual(both());
	});

	test("won: a held prize counts when it arrives", async () => {
		const [ana, ben] = [await wisher(), await wisher()];
		const ids = await grantItems(ben, hat);
		const ref = { refId: newId(), refType: "Giveaway" } as const;
		await withTransaction((session) =>
			holdFromInventory(ben.userId, ids.map(String), ref, session)
		);
		expect(await wishesOf(ana.userId)).toEqual(both());
		await withTransaction((session) => awardHeld(ref, ana, session));
		expect(await wishesOf(ana.userId)).toEqual([coat]);
	});
});

describe("nothing arrived", () => {
	test("a grant that is undone keeps the wish", async () => {
		const ana = await wisher();
		const undone = withTransaction(async (session) => {
			await grantItems(ana, hat, 1, session);
			throw new Error("the payment failed");
		});
		await expect(undone).rejects.toThrow("the payment failed");
		expect(await wishesOf(ana.userId)).toEqual(both());
	});

	test("an own copy that comes back from a hold keeps a new wish", async () => {
		const ana = await wisher();
		const ids = await grantItems(ana, hat);
		await StoreFavouriteModel.create({ itemId: hat, userId: ana.userId });
		const ref = { refId: newId(), refType: "Giveaway" } as const;
		await withTransaction((session) =>
			holdFromInventory(ana.userId, ids.map(String), ref, session)
		);
		await withTransaction((session) => returnHeld(ref, session));
		expect(await wishesOf(ana.userId)).toEqual(both());
	});
});

test("arrivals are put together per player, without copies nobody owns", () => {
	const [a, b, x, y] = [newId(), newId(), newId(), newId()];
	expect(
		itemsByPlayer([
			{ itemId: x, userId: a },
			{ itemId: x, userId: a },
			{ itemId: y, userId: a },
			{ itemId: y, userId: b },
			{ itemId: y, userId: null },
		] as Parameters<typeof itemsByPlayer>[0])
	).toEqual(
		new Map([
			[String(a), [String(x), String(y)]],
			[String(b), [String(y)]],
		])
	);
});
