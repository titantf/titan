// A present someone else wrapped (#1351) in a friend's backpack, seen from
// their collection book (#4987): its item still counts as missing, in the list
// and when a friend pays for it. A refusal would tell what is inside.
import { expect, test } from "bun:test";
import { type BookGaps, bookGapsSchema } from "@hype/contracts/wishlist";
import { FollowModel, InventoryItemModel } from "@hype/db";

import {
	makeItem,
	makeUser,
	type Oid,
	profileOf,
	setupTestDb,
	testDbUrl,
} from "../../services/commerce/test-helpers";
import { invalidateStoreCatalog } from "../../services/inventory/catalog-cache";
import { clearCache } from "../../services/stats/cache";

// The server modules connect to DATABASE_URL on import.
process.env.DATABASE_URL = testDbUrl("wishlist-present");
process.env.JOBS_ENABLED = "false";
const { call, errorCode, json } = await import("./hub-test-app");

setupTestDb("wishlist-present");

const PRICE = 500;

const steamIdOf = async (user: Oid) => String((await profileOf(user))?.steamId);

/** Ana has an emote as a present of `wrapper`; Ben is a friend who can pay. */
async function bookWithPresent(wrapper: "ben" | "cas") {
	const [ana, ben, cas] = await Promise.all([
		makeUser(),
		makeUser({ credits: 2000 }),
		makeUser(),
	]);
	await FollowModel.create([
		{ followeeId: ana, followerId: ben },
		{ followeeId: ben, followerId: ana },
	]);
	const emote = await makeItem({
		name: "Emote Inside",
		price: PRICE,
		type: "Emote",
	});
	clearCache("items:catalog");
	invalidateStoreCatalog();
	const steamId = await steamIdOf(ana);
	await InventoryItemModel.create({
		itemId: emote,
		steamId,
		userId: ana,
		wrap: { at: new Date(), by: { ben, cas }[wrapper] },
	});
	const { gaps } = bookGapsSchema.parse(
		await json<BookGaps>(
			await call("GET", `/wishlist/players/${steamId}/gaps`, { as: ben })
		)
	);
	const gift = await call("POST", `/wishlist/players/${steamId}/gifts`, {
		as: ben,
		body: { currency: "credits", expectedPrice: PRICE, itemId: emote },
	});
	return {
		copies: await InventoryItemModel.countDocuments({
			itemId: emote,
			userId: ana,
		}),
		credits: (await profileOf(ben))?.credits,
		gift,
		offered: gaps.some((gap) => gap.itemId === emote),
	};
}

test("a friend can give what is only in a present of somebody else", async () => {
	const { copies, credits, gift, offered } = await bookWithPresent("cas");
	expect(offered).toBe(true);
	expect(gift.status).toBe(200);
	expect(credits).toBe(2000 - PRICE);
	expect(copies).toBe(2);
});

test("the friend who wrapped it is not offered the same item again", async () => {
	const { copies, credits, gift, offered } = await bookWithPresent("ben");
	expect(offered).toBe(false);
	expect(await errorCode(gift)).toBe("WISH_GONE");
	expect(credits).toBe(2000);
	expect(copies).toBe(1);
});
