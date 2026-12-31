// Titan+ only, dated and limited shop items (#1811). Every sale runs through
// executePurchase (./purchase), which calls takeSaleRules inside the money
// transaction, so no way to buy goes past the rules: single buys, the cart,
// gifts, bundles, gem items, the in-game shop and the Supply Store. The looks
// bought in the Loadout come here through ./look-sale-rules.
import { StoreItemModel } from "@hype/db";

import { isPlusActive } from "../core/badges";
import { CommerceError } from "./errors";
import { cleanItemName, type StoreItemLean } from "./items";
import { assertOnSale } from "./sale-window";
import type { ClientSession, ObjectId } from "./types";
import { getProfileByUserId } from "./users";

type Lines = readonly { item: { _id: ObjectId } }[];

/** How many copies of each item a purchase holds, by item id. */
export function copiesPerItem(lines: Lines): Map<string, number> {
	const counts = new Map<string, number>();
	for (const { item } of lines) {
		const key = String(item._id);
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	return counts;
}

function soldOut(name: string, left: number): CommerceError {
	const why =
		left > 0 ? `Only ${left} of ${name} left.` : `${name} is sold out.`;
	return new CommerceError(409, "SOLD_OUT", `${why} Nothing was charged.`);
}

/**
 * Take `n` copies out of a limited item. The update holds the limit itself,
 * and a purchase that fails later gives the copies back with its transaction.
 * Two buyers at once write the same document: one waits or runs again and
 * then sees what the other left.
 */
async function takeCopies(
	item: StoreItemLean,
	n: number,
	session: ClientSession
): Promise<void> {
	const limit = item.shopLimit ?? 0;
	const left = Math.max(0, limit - (item.limitSold ?? 0));
	if (n > left) {
		throw soldOut(cleanItemName(item.name), left);
	}
	// `timestamps: false`: the in-game catalog sends an item again when its
	// `updatedAt` moves, and a sale changes nothing it shows.
	const taken = await StoreItemModel.updateOne(
		{ _id: item._id, limitSold: { $not: { $gt: limit - n } } },
		{ $inc: { limitSold: n } },
		{ session, timestamps: false }
	);
	if (taken.matchedCount === 0) {
		throw soldOut(cleanItemName(item.name), 0);
	}
}

/** Which of `itemIds` the shop sells a limited number of. */
export async function limitedItems(
	itemIds: ObjectId[],
	session: ClientSession
): Promise<Set<string>> {
	const rows = await StoreItemModel.find(
		{ _id: { $in: itemIds }, shopLimit: { $gt: 0 } },
		"_id",
		{ session }
	).lean<{ _id: ObjectId }[]>();
	return new Set(rows.map(({ _id }) => String(_id)));
}

/**
 * Give back `n` copies a purchase took with `takeSaleRules` at `takenAt`: it
 * was undone. A limit that started later never counted them (#6111).
 */
export async function returnCopies(
	itemId: ObjectId,
	n: number,
	takenAt: Date,
	session: ClientSession
): Promise<void> {
	await StoreItemModel.updateOne(
		{
			_id: itemId,
			limitSold: { $gte: n },
			limitStartedAt: { $not: { $gt: takenAt } },
		},
		{ $inc: { limitSold: -n } },
		{ session, timestamps: false }
	);
}

/**
 * Check the sale rules of everything in a purchase and take its limited
 * copies. The buyer needs Titan+, not the player who gets a gift.
 */
export async function takeSaleRules(
	buyer: { userId: ObjectId | string },
	lines: Lines,
	session: ClientSession
): Promise<void> {
	const items = await StoreItemModel.find(
		{
			$or: [
				{ plusOnly: true },
				{ saleEndsAt: { $gt: 0 } },
				{ saleStartsAt: { $gt: 0 } },
				{ shopLimit: { $gt: 0 } },
			],
			_id: { $in: lines.map((line) => line.item._id) },
		},
		"limitSold name plusOnly saleEndsAt saleStartsAt shopLimit",
		{ session }
	)
		.sort({ _id: 1 })
		.lean<StoreItemLean[]>();
	if (items.length === 0) {
		return;
	}
	assertOnSale(items);
	const member = items.find((item) => item.plusOnly);
	if (member) {
		const { plusUntil } = await getProfileByUserId(buyer.userId, session);
		if (!isPlusActive(plusUntil)) {
			throw new CommerceError(
				403,
				"PLUS_REQUIRED",
				`Only Titan+ players can buy ${cleanItemName(member.name)}. Nothing was charged.`
			);
		}
	}
	const counts = copiesPerItem(lines);
	for (const item of items) {
		if ((item.shopLimit ?? 0) > 0) {
			// biome-ignore lint/performance/noAwaitInLoops: writes share one transaction session
			await takeCopies(item, counts.get(String(item._id)) ?? 0, session);
		}
	}
}
