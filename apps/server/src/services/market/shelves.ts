// The shelves of a player's market stall: every active listing uses one, a
// Shelf Expander (`Item_BackpackExpander`) adds more (inventory/use.ts). The
// rules and the count from `Profile.maxSlots` are in
// @hype/contracts/market-limits. Mystery boxes and buy orders use no shelf.
import {
	SHELF_EXPANDER_FUNCTION,
	SHELF_RULES,
	shelvesFromSlots,
} from "@hype/contracts/market-limits";
import {
	InventoryItemModel,
	MarketListingModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { Effect } from "effect";

import { fromPromise } from "../../lib/effect/promise";
import { runPromise } from "../../lib/effect/runtime";
import {
	type Actor,
	type Id,
	loadItemViewsEffect,
	marketFail,
	type Session,
	toObjectId,
} from "./common";

/** Shelves the account has and the listings that use them. */
const usageOf = (userId: Id, session?: Session) =>
	Effect.gen(function* () {
		const [profile, used] = yield* fromPromise(() =>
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
			])
		);
		return { total: shelvesFromSlots(profile?.maxSlots ?? 0), used };
	});

/**
 * In a new listing's transaction, before the item moves: refuses it when no
 * shelf is free. The profile write first makes two listings of one player at
 * the same moment conflict, so the second one retries and counts the first.
 */
export const assertShelfFreeEffect = Effect.fnUntraced(function* (
	actor: Actor,
	session: Session
) {
	yield* fromPromise(() =>
		ProfileModel.updateOne(
			{ userId: toObjectId(actor.userId) },
			{ $inc: { listingWrites: 1 } },
			{ session }
		)
	);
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

/**
 * The caller's stall for the market pages: shelves, the Shelf Expanders they
 * own (smallest first), and the expander's market page (the Epic one).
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
							itemId: { $in: defs.map((d) => d._id) },
							userId: toObjectId(userId),
						},
						{ favourite: 1, itemId: 1 }
					)
						.limit(500)
						.lean()
				);
	const views = yield* loadItemViewsEffect(rows.map((r) => r.itemId));
	const adds = (quality: string) => SHELF_RULES.perExpander[quality] ?? 0;
	const expanders = rows
		.flatMap((r) => {
			const item = views.get(String(r.itemId));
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
