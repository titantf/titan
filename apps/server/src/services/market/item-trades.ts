// Listings that sell for items: the seller names 1 to 4 wanted catalogue
// items (and optionally credits on top); a buyer who owns them all trades for
// the listing at once. A fixed-price, instant swap, behind the same
// `active` → `sold` flip as a credit listing.
import type { TradeOptions } from "@hype/contracts/market-exchange";
import {
	LISTING_WANT_MAX_KINDS,
	LISTING_WANT_MAX_QUANTITY,
} from "@hype/contracts/market-exchange";
import {
	InventoryItemModel,
	MarketListingModel,
	StoreItemModel,
} from "@hype/db";
import { getBalances } from "@hype/db/lib/wallet";

import { handOver } from "../inventory";
import type { Actor, Id, ObjectId, Session } from "./common";
import { itemLabel, loadItemViews, MarketError, toObjectId } from "./common";
import type { ListingLean } from "./listing-views";
import { assertWantable } from "./tradable";

export interface WantInput {
	itemId: Id;
	quantity: number;
}

/**
 * Check what a listing asks for. A wanted item is anything a trade offer can
 * carry (any catalogue item: trade offers move every inventory item), except
 * currency-like items (gift cards, EXP packs) and locked Flair
 * (./tradable.ts). Returns the wants as stored.
 */
export async function validateWants(
	wants: WantInput[],
	listedItemId: Id,
	session: Session
): Promise<{ itemId: ObjectId; quantity: number }[]> {
	if (wants.length === 0 || wants.length > LISTING_WANT_MAX_KINDS) {
		throw new MarketError(
			400,
			"INVALID_WANTS",
			`Ask for 1 to ${LISTING_WANT_MAX_KINDS} different items.`
		);
	}
	const ids = wants.map((w) => String(w.itemId));
	if (new Set(ids).size !== ids.length) {
		throw new MarketError(
			400,
			"INVALID_WANTS",
			"Each wanted item can be named once. Raise its quantity instead."
		);
	}
	for (const want of wants) {
		if (
			!Number.isSafeInteger(want.quantity) ||
			want.quantity < 1 ||
			want.quantity > LISTING_WANT_MAX_QUANTITY
		) {
			throw new MarketError(
				400,
				"INVALID_WANTS",
				`Ask for 1 to ${LISTING_WANT_MAX_QUANTITY} of each item.`
			);
		}
	}
	if (ids.includes(String(listedItemId))) {
		throw new MarketError(
			400,
			"INVALID_WANTS",
			"You cannot ask for the item you are selling."
		);
	}
	await assertWantsTradable(ids, session);
	return wants.map((w) => ({
		itemId: toObjectId(w.itemId),
		quantity: w.quantity,
	}));
}

/**
 * Every wanted catalogue item exists and may be traded. Asked when the
 * listing is made and again at the moment of the swap: an item that stopped
 * being tradable in between is not swapped.
 */
export async function assertWantsTradable(
	itemIds: Id[],
	session: Session
): Promise<void> {
	const defs = await StoreItemModel.find(
		{ _id: { $in: itemIds.map(toObjectId) } },
		{ function: 1, type: 1 },
		{ session }
	).lean<{ _id: ObjectId; function?: string | null; type?: string | null }[]>();
	if (defs.length !== itemIds.length) {
		throw new MarketError(404, "NOT_FOUND", "Unknown wanted item.");
	}
	for (const def of defs) {
		assertWantable(def);
	}
}

interface CopyLean {
	_id: ObjectId;
	favourite?: boolean | null;
	itemId: ObjectId;
	loadoutSlot?: number | null;
}

/** Copies of one wanted item a single read looks at. */
const COPY_SCAN = 50;

const isPlain = (copy: CopyLean) =>
	!copy.favourite &&
	(copy.loadoutSlot === null || copy.loadoutSlot === undefined);

/** The buyer's copies of every wanted item, oldest first. */
async function copiesOf(
	userId: Id,
	wants: { itemId: ObjectId; quantity: number }[],
	session?: Session
): Promise<Map<string, CopyLean[]>> {
	const byItem = new Map<string, CopyLean[]>();
	for (const want of wants) {
		// biome-ignore lint/performance/noAwaitInLoops: at most 4 wants, one session
		const rows = await InventoryItemModel.find(
			{ itemId: want.itemId, userId: toObjectId(userId) },
			{ favourite: 1, itemId: 1, loadoutSlot: 1 },
			session ? { session } : {}
		)
			.sort({ _id: 1 })
			.limit(COPY_SCAN)
			.lean<CopyLean[]>();
		byItem.set(String(want.itemId), rows);
	}
	return byItem;
}

/** The plainest copies: never an equipped or favourited one, oldest first. */
const defaultPick = (copies: CopyLean[], quantity: number): CopyLean[] =>
	copies.filter(isPlain).slice(0, quantity);

/** What "Trade for it" would move for this viewer (nothing is changed). */
export async function tradeOptions(
	viewerId: Id,
	listingId: Id
): Promise<TradeOptions> {
	const listing = await MarketListingModel.findOne({
		_id: toObjectId(listingId),
		forItems: true,
		status: "active",
	}).lean<ListingLean>();
	if (!listing) {
		throw new MarketError(
			404,
			"NOT_FOUND",
			"This listing is gone or does not ask for items."
		);
	}
	const wants = listing.wants ?? [];
	const [copies, items, balances] = await Promise.all([
		copiesOf(viewerId, wants),
		loadItemViews(wants.map((w) => w.itemId)),
		getBalances(viewerId),
	]);
	const rows = wants.flatMap((want) => {
		const item = items.get(String(want.itemId));
		const mine = copies.get(String(want.itemId)) ?? [];
		return item
			? [
					{
						copies: mine.map((c) => ({
							equipped: !(
								c.loadoutSlot === null || c.loadoutSlot === undefined
							),
							favourite: Boolean(c.favourite),
							inventoryItemId: String(c._id),
						})),
						item,
						picked: defaultPick(mine, want.quantity).map((c) => String(c._id)),
						quantity: want.quantity,
					},
				]
			: [];
	});
	return {
		canFulfil:
			String(listing.sellerId) !== String(viewerId) &&
			(balances?.credits ?? 0) >= listing.price &&
			rows.length === wants.length &&
			rows.every((r) => r.copies.length >= r.quantity),
		credits: listing.price,
		wants: rows,
	};
}

const missing = (message: string, details?: unknown) =>
	new MarketError(409, "MISSING_ITEMS", message, details);

/**
 * The inventory copies the buyer gives for `wants`: the ones they chose
 * (`give`, which must be theirs and match the wants exactly), or the
 * plainest ones. Throws `409 MISSING_ITEMS` when they do not cover a want.
 */
export async function resolveGiven(
	actor: Actor,
	wants: { itemId: ObjectId; quantity: number }[],
	give: string[] | undefined,
	session: Session
): Promise<CopyLean[]> {
	if (!give) {
		const copies = await copiesOf(actor.userId, wants, session);
		const items = await loadItemViews(
			wants.map((w) => w.itemId),
			session
		);
		return wants.flatMap((want) => {
			const picked = defaultPick(
				copies.get(String(want.itemId)) ?? [],
				want.quantity
			);
			if (picked.length < want.quantity) {
				throw missing(
					`You need ${want.quantity} × ${itemLabel(items.get(String(want.itemId)))} that are not equipped or favourited. Pick the copies to give, or get more.`,
					{ itemId: String(want.itemId), needed: want.quantity }
				);
			}
			return picked;
		});
	}
	if (new Set(give).size !== give.length) {
		throw missing("The same copy was picked twice.");
	}
	const rows = await InventoryItemModel.find(
		{ _id: { $in: give.map(toObjectId) }, userId: toObjectId(actor.userId) },
		{ favourite: 1, itemId: 1, loadoutSlot: 1 },
		{ session }
	).lean<CopyLean[]>();
	if (rows.length !== give.length) {
		throw missing("One of the picked items is no longer in your inventory.");
	}
	const counts = new Map<string, number>();
	for (const row of rows) {
		counts.set(String(row.itemId), (counts.get(String(row.itemId)) ?? 0) + 1);
	}
	const exact =
		counts.size === wants.length &&
		wants.every((w) => counts.get(String(w.itemId)) === w.quantity);
	if (!exact) {
		throw missing(
			"The picked items are not exactly what this listing asks for."
		);
	}
	return rows;
}

/**
 * Move the given copies from the buyer to the seller, through the item
 * gateway (one `traded` history entry per copy, for the listing). Every move
 * is scoped to the buyer as owner: a copy the buyer listed, traded away or
 * sold at the same moment is not moved, and the whole trade is refused.
 */
export async function moveToSeller(
	copies: CopyLean[],
	buyerId: Id,
	seller: { steamId?: string | null; userId: ObjectId },
	listingId: Id,
	session: Session
): Promise<void> {
	const ref = { id: listingId, type: "MarketListing" };
	for (const copy of copies) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential conditional moves inside one transaction
		const serial = await handOver(
			copy._id,
			toObjectId(buyerId),
			seller,
			{ event: "traded", ref, via: "listing" },
			session
		);
		if (serial === null) {
			throw missing("One of the items is no longer in your inventory.");
		}
	}
}
