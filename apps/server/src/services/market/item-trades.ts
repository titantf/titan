// Listings that sell for items: the seller names 1 to 4 wanted catalogue
// items (and optionally credits on top); a buyer who owns them all trades for
// the listing at once. A fixed-price, instant swap, behind the same
// `active` → `sold` flip as a credit listing.
import {
	LISTING_WANT_MAX_KINDS,
	LISTING_WANT_MAX_QUANTITY,
	type TradeOptions,
} from "@hype/contracts/market-exchange";
import {
	InventoryItemModel,
	MarketListingModel,
	StoreItemModel,
} from "@hype/db";
import { getBalances } from "@hype/db/lib/wallet";

import { handOver } from "../inventory";
import {
	brokenMessage,
	ITEM_BROKEN,
	isBroken,
	NOT_BROKEN,
} from "../inventory/broken";
import {
	COPY_FIELDS,
	copyViews,
	type StoredCopy,
} from "../inventory/item-copies";
import {
	ITEM_STACK,
	isStack,
	NOT_STACK,
	stackMessage,
} from "../inventory/old-stack";
import { plainCopiesFirst } from "../inventory/plain-copies";
import { wornCopyIds } from "../inventory/worn-now";
import {
	ITEM_WRAPPED,
	isWrapped,
	NOT_WRAPPED,
	wrappedMessage,
} from "../inventory/wrapped";

import {
	type Actor,
	type Id,
	itemLabel,
	loadItemViews,
	MarketError,
	type ObjectId,
	type Session,
	toObjectId,
} from "./common";
import type { ListingLean } from "./listing-views";
import { assertWantable, isPlainCopy, type TradableDef } from "./tradable";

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
		{ function: 1, isTradable: 1, type: 1 },
		{ session }
	).lean<(TradableDef & { _id: ObjectId })[]>();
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
	heldUntil?: Date | null;
	itemId: ObjectId;
	quantity?: number | null;
	shiny?: boolean | null;
	unusual?: number | null;
}

/** A copy the buyer chose, with what can keep it from being given. */
type GivenRow = CopyLean & {
	weapon?: { brokenAt?: Date | null } | null;
	wrap?: unknown;
};

/** A copy the buyer can pick, with all it has (#1621). */
type OwnedCopy = CopyLean & StoredCopy;

/** Copies of one wanted item a single read looks at. */
const COPY_SCAN = 50;

/**
 * The buyer's copies of every wanted item: plain ones first, oldest first. A
 * present (#1351) is none of them: naming it would tell what is inside. Nor is
 * an old stack: a want counts single copies.
 */
async function copiesOf(
	userId: Id,
	wants: { itemId: ObjectId; quantity: number }[],
	session?: Session
): Promise<Map<string, OwnedCopy[]>> {
	const byItem = new Map<string, OwnedCopy[]>();
	for (const want of wants) {
		// biome-ignore lint/performance/noAwaitInLoops: at most 4 wants, one session
		const rows = await plainCopiesFirst<OwnedCopy>(
			{
				...NOT_BROKEN,
				...NOT_STACK,
				...NOT_WRAPPED,
				itemId: want.itemId,
				userId: toObjectId(userId),
			},
			{ ...COPY_FIELDS, favourite: 1, heldUntil: 1 },
			{ limit: COPY_SCAN, session }
		);
		byItem.set(String(want.itemId), rows);
	}
	return byItem;
}

const onHold = ({ heldUntil }: CopyLean): boolean =>
	Boolean(heldUntil && heldUntil.getTime() > Date.now());

/**
 * The plainest copies: never `worn`, favourited, Unusual or Shiny, oldest
 * first. The trade refuses one on hold, so those come last (#4275).
 */
const defaultPick = (
	copies: CopyLean[],
	quantity: number,
	worn: ReadonlySet<string>
): CopyLean[] =>
	copies
		.filter(
			(copy) =>
				isPlainCopy(copy, worn.has(String(copy._id))) &&
				!(copy.unusual || copy.shiny)
		)
		.sort((a, b) => Number(onHold(a)) - Number(onHold(b)))
		.slice(0, quantity);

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
	const [copies, items, balances, worn] = await Promise.all([
		copiesOf(viewerId, wants),
		loadItemViews(wants.map((w) => w.itemId)),
		getBalances(viewerId),
		wornCopyIds(
			viewerId,
			wants.map((w) => w.itemId)
		),
	]);
	const owned = [...copies.values()].flat();
	const views = await copyViews(owned, viewerId);
	const viewOf = new Map(owned.map((c, i) => [String(c._id), views[i]]));
	const rows = wants.flatMap((want) => {
		const item = items.get(String(want.itemId));
		const mine = copies.get(String(want.itemId)) ?? [];
		return item
			? [
					{
						copies: mine.map((c) => ({
							...viewOf.get(String(c._id)),
							equipped: worn.has(String(c._id)),
							favourite: Boolean(c.favourite),
							inventoryItemId: String(c._id),
						})),
						item,
						picked: defaultPick(mine, want.quantity, worn).map((c) =>
							String(c._id)
						),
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
 * plainest ones. Throws `409 MISSING_ITEMS` when they do not cover a want. The
 * rules of every other sale (#1351) come first, before the match with the wants.
 */
export async function resolveGiven(
	actor: Actor,
	wants: { itemId: ObjectId; quantity: number }[],
	give: string[] | undefined,
	session: Session
): Promise<CopyLean[]> {
	if (!give) {
		const copies = await copiesOf(actor.userId, wants, session);
		const wanted = wants.map((w) => w.itemId);
		const worn = await wornCopyIds(actor.userId, wanted, session);
		const items = await loadItemViews(wanted, session);
		return wants.flatMap((want) => {
			const picked = defaultPick(
				copies.get(String(want.itemId)) ?? [],
				want.quantity,
				worn
			);
			if (picked.length < want.quantity) {
				throw missing(
					`You need ${want.quantity} × ${itemLabel(items.get(String(want.itemId)))} that are not equipped, favourited or Unusual. Pick the copies to give, or get more.`,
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
		{ favourite: 1, itemId: 1, quantity: 1, "weapon.brokenAt": 1, wrap: 1 },
		{ session }
	).lean<GivenRow[]>();
	if (rows.some(isWrapped)) {
		throw new MarketError(409, ITEM_WRAPPED, wrappedMessage("given here"));
	}
	if (rows.some(isBroken)) {
		throw new MarketError(409, ITEM_BROKEN, brokenMessage("traded"));
	}
	if (rows.length !== give.length) {
		throw missing("One of the picked items is no longer in your inventory.");
	}
	const stack = rows.find(isStack);
	if (stack) {
		throw new MarketError(409, ITEM_STACK, stackMessage(stack, "traded"));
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
			{ actorId: buyerId, event: "traded", ref, via: "listing" },
			session
		);
		if (serial === null) {
			throw missing("One of the items is no longer in your inventory.");
		}
	}
}
