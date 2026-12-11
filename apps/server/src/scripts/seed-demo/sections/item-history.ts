// Item history and the drops feed: real actions through the API, so every
// entry and feed row is written by the code players use. One item gets a
// full story (found in a chest, sold twice and traded);
// a few more players unbox chests, one crafts a card set and one receives a
// shop gift. Copies seeded before the history get their first entry from
// the backfill, like a live database would.
import { InventoryItemModel, ItemHistoryModel, StoreItemModel } from "@hype/db";

import { backfillItemHistory } from "../../../services/inventory/history-backfill";
import { grantItems } from "../../../services/inventory/items";
import { CARD_COUNT, CARD_FIRST_LEGACY_ID } from "../catalogue";
import type { Seeder, SeedUser } from "../context";

const itemIdByName = async (name: string): Promise<string | null> => {
	const item = await StoreItemModel.findOne({ name }, { _id: 1 }).lean();
	return item ? String(item._id) : null;
};

/** Buy a Supply Chest and open it; returns the serial of what came out. */
async function unbox(
	s: Seeder,
	user: SeedUser,
	chestId: string,
	key: string
): Promise<number | null> {
	await s.attempt(
		user,
		"POST",
		"/commerce/shop/buy",
		{ itemId: chestId },
		{ key: `story:${key}:buy` }
	);
	const chest = await InventoryItemModel.findOne({
		itemId: chestId,
		userId: user.id,
	})
		.sort({ _id: -1 })
		.lean();
	if (!chest) {
		return null;
	}
	await s.attempt(
		user,
		"POST",
		"/inventory/chests/open",
		{ ids: [String(chest._id)] },
		{ key: `story:${key}:open` }
	);
	const found = await ItemHistoryModel.findOne({
		event: "created",
		origin: "chest",
		toUserId: user.id,
	})
		.sort({ _id: -1 })
		.lean();
	return found?.serial ?? null;
}

const rowOf = (serial: number) =>
	InventoryItemModel.findOne({ serial })
		.populate<{ itemId: { price?: number } }>("itemId", "price")
		.lean();

/** `seller` lists the copy and `buyer` buys it. */
async function sell(
	s: Seeder,
	serial: number,
	seller: SeedUser,
	buyer: SeedUser,
	factor: number
): Promise<void> {
	const row = await rowOf(serial);
	if (!row) {
		return;
	}
	const cents = Math.max(100, Math.round((row.itemId?.price ?? 0) * factor));
	const listing = await s.attempt<{ id?: string }>(
		seller,
		"POST",
		"/market/listings",
		{ inventoryItemId: String(row._id), price: (cents / 100).toFixed(2) },
		{ key: `story:list:${serial}:${seller.key}` }
	);
	if (listing?.id) {
		await s.attempt(buyer, "POST", `/market/listings/${listing.id}/buy`);
	}
}

export async function seedItemHistory(s: Seeder): Promise<void> {
	await backfillItemHistory();
	const chestId = await itemIdByName("Supply Chest");
	if (!chestId) {
		s.log("item-history: no Supply Chest in the catalogue, story skipped");
		return;
	}
	const [finder, second, third, keeper] = ["u18", "u19", "u20", "u06"].map(
		(key) => s.user(key)
	) as [SeedUser, SeedUser, SeedUser, SeedUser];

	// 1. The story item: found, sold twice and traded.
	const serial = await unbox(s, finder, chestId, "finder");
	if (serial) {
		await sell(s, serial, finder, second, 0.9);
		await sell(s, serial, second, third, 1.2);
		const row = await rowOf(serial);
		const url = await s.attempt<{ partner: string; secret: string }>(
			keeper,
			"GET",
			"/market/trades/url"
		);
		if (row && url) {
			const offer = await s.attempt<{ id?: string }>(
				third,
				"POST",
				"/market/trades",
				{
					message: "Yours, as promised.",
					myItems: [String(row._id)],
					partner: url.partner,
					secret: url.secret,
					theirItems: [],
				},
				{ key: `story:trade:${serial}` }
			);
			if (offer?.id) {
				await s.attempt(keeper, "POST", `/market/trades/${offer.id}/accept`);
			}
		}
	}

	// 2. More luck for the feed: a handful of players unbox a chest each.
	for (const key of ["u21", "u22", "u23", "u24", "u25", "u26"]) {
		await unbox(s, s.user(key), chestId, key);
	}

	// 3. A crafted card set (cards drop in game, so they are granted as drops).
	const crafter = s.user("u19");
	const cards = await StoreItemModel.find(
		{
			legacyId: {
				$gte: CARD_FIRST_LEGACY_ID,
				$lt: CARD_FIRST_LEGACY_ID + CARD_COUNT,
			},
		},
		{ _id: 1 }
	).lean();
	for (const card of cards) {
		await grantItems(
			{ steamId: crafter.steamId, userId: crafter.id },
			card._id,
			1,
			undefined,
			{ cause: { origin: "drop" } }
		);
	}
	await s.attempt(crafter, "POST", "/inventory/cards/craft", { series: 1 });

	// 4. A shop gift: its history starts with "a gift from".
	const giftId = await itemIdByName("$5 Gift Card");
	if (giftId) {
		await s.attempt(
			s.user("u07"),
			"POST",
			"/commerce/gifts/giftcard",
			{ itemId: giftId, recipientId: keeper.id },
			{ key: "story:gift" }
		);
	}
}
