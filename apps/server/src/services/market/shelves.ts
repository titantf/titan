// The shelves of a player's market stall: every active listing and every
// running auction uses one, a Shelf Expander (`Item_BackpackExpander`) adds
// more (inventory/use.ts). The rules and the count from `Profile.maxSlots` are
// in @hype/contracts/market-limits. Bundles and buy orders use no shelf.
import {
	SHELF_EXPANDER_FUNCTION,
	SHELF_RULES,
	shelvesFromSlots,
} from "@hype/contracts/market-limits";
import {
	InventoryItemModel,
	MarketAuctionModel,
	MarketListingModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { Effect } from "effect";

import { fromPromise, tryFromPromise } from "../../lib/effect/promise";
import { runPromise } from "../../lib/effect/runtime";
import { inventoryCopies } from "../inventory/item-copies";
import { NOT_WRAPPED } from "../inventory/wrapped";
import {
	type Actor,
	asCopy,
	type Id,
	isMarketError,
	loadItemViewsEffect,
	marketFail,
	type Session,
	toObjectId,
} from "./common";
import { assertKept } from "./kept";

/** Shelves the account has, and the listings and auctions that use them. */
const usageOf = (userId: Id, session?: Session) =>
	Effect.gen(function* () {
		const [profile, listings, auctions] = yield* fromPromise(() =>
			Promise.all([
				ProfileModel.findOne(
					{ userId: toObjectId(userId) },
					{ maxSlots: 1 },
					{ session }
				).lean<{ maxSlots?: number }>(),
				MarketListingModel.countDocuments(
					{ sellerId: toObjectId(userId), status: "active" },
					{ session }
				),
				MarketAuctionModel.countDocuments(
					{ sellerId: toObjectId(userId), status: "active" },
					{ session }
				),
			])
		);
		return {
			total: shelvesFromSlots(profile?.maxSlots ?? 0),
			used: listings + auctions,
		};
	});

/**
 * In the transaction of a new listing or auction, before the item moves:
 * refuses it when no shelf is free or the account is being deleted. The profile
 * write of `assertKept` first makes two of one player at the same moment
 * conflict, so the second one retries and counts the first.
 */
export const assertShelfFreeEffect = Effect.fnUntraced(function* (
	actor: Actor,
	session: Session
) {
	yield* tryFromPromise(() => assertKept(actor, session), isMarketError);
	const usage = yield* usageOf(actor.userId, session);
	if (usage.used < usage.total) {
		return usage;
	}
	const more =
		usage.total >= SHELF_RULES.cap
			? "Remove a listing to sell another item."
			: "Remove a listing or use a Shelf Expander to sell another item.";
	return yield* marketFail(
		409,
		"SHELVES_FULL",
		`All ${usage.total} shelves of your market stall are in use. ${more}`,
		usage
	);
});

/** `assertShelfFreeEffect` for a plain transaction (./auctions.ts). */
export const assertShelfFree = (actor: Actor, session: Session) =>
	runPromise(assertShelfFreeEffect(actor, session));

/**
 * The caller's stall for the market pages: shelves, the Shelf Expanders they
 * can use (smallest first; a wrapped present has to be opened before it can be
 * used up), and the expander's market page (the Epic one).
 */
export const marketShelvesEffect = Effect.fn("market.shelves")(function* (
	userId: Id
) {
	const usage = yield* usageOf(userId);
	const defs = yield* fromPromise(() =>
		StoreItemModel.find(
			{
				function: SHELF_EXPANDER_FUNCTION,
				quality: { $in: Object.keys(SHELF_RULES.perExpander) },
			},
			{ _id: 1, quality: 1 }
		).lean<{ _id: Id; quality?: string }[]>()
	);
	const rows =
		defs.length === 0
			? []
			: yield* fromPromise(() =>
					InventoryItemModel.find(
						{
							...NOT_WRAPPED,
							itemId: { $in: defs.map((d) => d._id) },
							userId: toObjectId(userId),
						},
						{ favourite: 1, itemId: 1 }
					)
						.limit(500)
						.lean()
				);
	const [views, copies] = yield* Effect.all(
		[
			loadItemViewsEffect(rows.map((r) => r.itemId)),
			fromPromise(() =>
				inventoryCopies(
					rows.map((r) => r._id),
					userId
				)
			),
		],
		{ concurrency: "unbounded" }
	);
	const adds = (quality: string) => SHELF_RULES.perExpander[quality] ?? 0;
	const expanders = rows
		.flatMap((r) => {
			const item = asCopy(
				views.get(String(r.itemId)),
				copies.get(String(r._id))
			);
			return item
				? [
						{
							favourite: Boolean(r.favourite),
							inventoryItemId: String(r._id),
							item,
						},
					]
				: [];
		})
		.sort((a, b) => adds(a.item.quality) - adds(b.item.quality));
	const epic = defs.find((d) => d.quality === "Epic") ?? defs[0];
	return {
		expanderItemId: epic ? String(epic._id) : null,
		expanders,
		...usage,
	};
});

export const marketShelves = (userId: Id) =>
	runPromise(marketShelvesEffect(userId));
