// Bundles: items one player sells together at one price, with every item in
// view before the sale (./mysterybox-list.ts). They were mystery boxes, and the
// code, the collection and the API keep that name (legacy mysterybox / mysterybox_item:
// load_mysteryboxes.php, load_inventory_items_for_mysterybox.php,
// new_mysterybox.php, buy_mysterybox.php). A box holds its items (see
// ../inventory/holds.ts): they leave the seller's inventory when the box is
// made and go to the buyer's inventory, or back to the seller's on withdraw.
import {
	type BuyMysteryboxResult,
	MYSTERYBOX_MAX_ITEMS,
	type StakeItem,
} from "@hype/contracts/market";
import {
	ActivityModel,
	InventoryItemModel,
	MysteryboxItemModel,
	MysteryboxModel,
} from "@hype/db";
import { transfer } from "@hype/db/lib/wallet";
import { Effect } from "effect";

import { fromPromise, tryFromPromise } from "../../lib/effect/promise";
import { runPromise } from "../../lib/effect/runtime";
import { now, transaction } from "../../lib/effect/services";
import {
	awardHeldItems,
	boxableRows,
	holdItems,
	InventoryError,
	releaseHeldItems,
} from "../inventory";
import { brokenMessage, ITEM_BROKEN, isBroken } from "../inventory/broken";
import { inventoryCopies } from "../inventory/item-copies";
import { ITEM_WRAPPED, isWrapped, wrappedMessage } from "../inventory/wrapped";

import {
	type Actor,
	asCopy,
	dollars,
	type Id,
	isInsufficientFunds,
	isMarketError,
	loadItemViewsEffect,
	MarketError,
	marketFail,
	matchesSearch,
	notifyEffect,
	type ObjectId,
	type Session,
	toObjectId,
} from "./common";
import { assertKept } from "./kept";
import { boxContents } from "./mysterybox-contents";
import type { BoxLean } from "./mysterybox-list";
import { assertBundleWearAsSeen, type SeenWear } from "./sale-wear";
import { assertMayLeave } from "./tradable";
import { transferAllowedEffect } from "./transfer-guard";

export const boxRef = (boxId: ObjectId) => ({
	refId: boxId,
	refType: "Mysterybox",
});

/**
 * load_inventory_items_for_mysterybox.php: the caller's inventory items a new
 * box can hold, by name. `id` is the inventory row.
 */
export const stakeItemsForBoxEffect = Effect.fn("market.stakeItemsForBox")(
	function* (userId: Id, search?: string) {
		const owner = toObjectId(userId);
		const rows = yield* fromPromise(() => boxableRows(owner, search));
		const [items, copies] = yield* Effect.all(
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
		return rows
			.flatMap((r): StakeItem[] => {
				const item = asCopy(
					items.get(String(r.itemId)),
					copies.get(String(r._id))
				);
				return item ? [{ id: String(r._id), item }] : [];
			})
			.filter((r) => matchesSearch(r.item, search))
			.sort((a, b) => a.item.name.localeCompare(b.item.name));
	}
);

export const stakeItemsForBox = (
	userId: Id,
	search?: string
): Promise<StakeItem[]> => runPromise(stakeItemsForBoxEffect(userId, search));

export interface CreateBoxInput {
	/** Inventory rows of the seller. */
	itemIds: string[];
	message: string;
	name: string;
	priceCents: number;
}

/** new_mysterybox.php: take inventory items into a new box for sale. */
export const createMysteryboxEffect = Effect.fn("market.createMysterybox")(
	function* (actor: Actor, input: CreateBoxInput) {
		const name = input.name.trim();
		if (!name) {
			return yield* marketFail(400, "MISSING_NAME", "Give your bundle a name.");
		}
		if (!Number.isSafeInteger(input.priceCents) || input.priceCents <= 0) {
			return yield* marketFail(
				400,
				"INVALID_PRICE",
				"Price must be above $0.00."
			);
		}
		const ids = [...new Set(input.itemIds)];
		if (ids.length === 0) {
			return yield* marketFail(
				400,
				"MIN_ITEMS",
				"Add at least one item to the bundle."
			);
		}
		if (ids.length > MYSTERYBOX_MAX_ITEMS) {
			return yield* marketFail(
				400,
				"MAX_ITEMS",
				`A bundle can hold at most ${MYSTERYBOX_MAX_ITEMS} items.`
			);
		}
		return yield* transaction((session) =>
			Effect.gen(function* () {
				yield* transferAllowedEffect({ actor, kind: "market", session });
				yield* tryFromPromise(() => assertKept(actor, session), isMarketError);
				// The picker leaves these out, but a copy can change while the form
				// is open: say why, not that it is gone.
				const rows = yield* fromPromise(() =>
					InventoryItemModel.find(
						{ _id: { $in: ids }, userId: actor.userId },
						{ favourite: 1, "weapon.brokenAt": 1, wrap: 1 },
						{ session }
					).lean()
				);
				// Every buyer sees what is in a bundle, so no present goes in one.
				if (rows.some(isWrapped)) {
					return yield* marketFail(
						409,
						ITEM_WRAPPED,
						wrappedMessage("put in a bundle")
					);
				}
				if (rows.some(isBroken)) {
					return yield* marketFail(
						409,
						ITEM_BROKEN,
						brokenMessage("put in a bundle")
					);
				}
				if (rows.some((row) => row.favourite)) {
					return yield* marketFail(
						409,
						"FAVOURITE",
						"Favourited items cannot be put in a bundle. Unfavourite them first."
					);
				}
				const [box] = yield* fromPromise(() =>
					MysteryboxModel.create(
						[
							{
								contentsShown: true,
								message: input.message,
								name,
								price: input.priceCents,
								sellerId: actor.userId,
								sellerSteamId: actor.steamId ?? undefined,
							},
						],
						{ session }
					)
				);
				if (!box) {
					return yield* Effect.die(new Error("Bundle insert failed"));
				}
				// Take every item out of the inventory (through the item gateway,
				// which records the hold), all or nothing: each must be the seller's.
				const held = yield* tryFromPromise(
					() => holdItems(actor.userId, ids, boxRef(box._id), session),
					(error): error is InventoryError => error instanceof InventoryError
				).pipe(
					Effect.mapError(
						() =>
							new MarketError(
								409,
								"ITEM_UNAVAILABLE",
								"One or more items are no longer available in your inventory."
							)
					)
				);
				yield* fromPromise(() =>
					MysteryboxItemModel.insertMany(
						held.map((copy, position) => ({
							// The stored field keeps its old name: it is the held copy.
							bankItemId: toObjectId(copy.id),
							boxId: box._id,
							itemId: copy.itemId,
							position,
							sellerId: actor.userId,
							steamId: actor.steamId ?? undefined,
						})),
						{ session }
					)
				);
				// Legacy activity post type 13.
				yield* fromPromise(() =>
					ActivityModel.create(
						[
							{
								actorId: actor.userId,
								payload: { name, price: input.priceCents },
								refId: String(box._id),
								refType: "Mysterybox",
								type: "market.mysterybox",
							},
						],
						{ session }
					)
				);
				return { id: String(box._id), itemCount: held.length };
			})
		);
	}
);

export const createMysterybox = (actor: Actor, input: CreateBoxInput) =>
	runPromise(createMysteryboxEffect(actor, input));

/**
 * Release the items held by `box` (still the seller's): to the buyer's
 * inventory on a sale, else back to the seller's. Scoped by the hold, so items
 * held by anything else are never touched. Answers the buyer's new copies.
 */
const releaseBoxItems = Effect.fnUntraced(function* (
	box: BoxLean,
	session: Session,
	newOwner?: Pick<Actor, "steamId" | "userId">
) {
	const rows = yield* fromPromise(() =>
		MysteryboxItemModel.find(
			{ boxId: box._id },
			{ bankItemId: 1 },
			{ session }
		).lean()
	);
	// Only the rows this box names, still owned by the seller.
	const scope = { ids: rows.map((r) => r.bankItemId), userId: box.sellerId };
	const none: BuyMysteryboxResult["got"] = [];
	if (!newOwner) {
		yield* fromPromise(() => releaseHeldItems(boxRef(box._id), session, scope));
		return none;
	}
	const ids = yield* fromPromise(() =>
		awardHeldItems(boxRef(box._id), newOwner, session, {
			event: "sold",
			scope,
		})
	);
	const copies = yield* fromPromise(() =>
		InventoryItemModel.find(
			{ _id: { $in: ids }, userId: newOwner.userId },
			{ itemId: 1 },
			{ session }
		).lean()
	);
	return copies.map((copy) => ({
		copyId: String(copy._id),
		itemId: String(copy.itemId),
	}));
});

/**
 * The items' own switches, asked again at the sale: staff can stop an item
 * while it is in an open bundle, as in an open listing (#4814). Taking the
 * bundle back never asks, so the seller always gets the items back. A weapon can
 * wear down in there too: it is compared with what the buyer saw.
 */
const assertBoxSellable = Effect.fnUntraced(function* (
	boxId: ObjectId,
	seenWear: readonly SeenWear[],
	session: Session
) {
	const rows = yield* fromPromise(() =>
		MysteryboxItemModel.find(
			{ boxId },
			{ bankItemId: 1, itemId: 1 },
			{ session }
		).lean()
	);
	const itemIds = rows.flatMap((row) => (row.itemId ? [row.itemId] : []));
	yield* tryFromPromise(
		() => assertMayLeave(itemIds, "market", session),
		isMarketError
	);
	yield* tryFromPromise(
		() =>
			assertBundleWearAsSeen(
				rows.map((row) => row.bankItemId),
				seenWear,
				session
			),
		isMarketError
	);
});

/** buy_mysterybox.php: pay the creator, move the box's items to the buyer's inventory. */
export const buyMysteryboxEffect = Effect.fn("market.buyMysterybox")(function* (
	actor: Actor,
	boxId: Id,
	seenWear: readonly SeenWear[] = []
) {
	const { box: sold, got } = yield* transaction((session) =>
		Effect.gen(function* () {
			const at = yield* now;
			// Only a bundle whose items are in view is for sale.
			const box = yield* fromPromise(() =>
				MysteryboxModel.findOneAndUpdate(
					{ _id: toObjectId(boxId), contentsShown: true, status: "active" },
					{ $set: { buyerId: actor.userId, closedAt: at, status: "sold" } },
					{ returnDocument: "before", session }
				).lean<BoxLean>()
			);
			if (!box) {
				const paused = yield* fromPromise(() =>
					MysteryboxModel.exists({
						_id: toObjectId(boxId),
						status: "active",
					}).session(session)
				);
				return yield* paused
					? marketFail(
							409,
							"CONTENTS_HIDDEN",
							"This bundle is not for sale until its seller shows what is in it."
						)
					: marketFail(
							409,
							"SOLD",
							"This bundle is not for sale any more. Somebody else bought it, or its seller took it back."
						);
			}
			if (String(box.sellerId) === String(actor.userId)) {
				return yield* marketFail(
					409,
					"OWN_BOX",
					"You cannot buy your own bundle."
				);
			}
			yield* assertBoxSellable(box._id, seenWear, session);
			yield* transferAllowedEffect({
				actor,
				creditsFrom: [actor],
				givers: [{ steamId: box.sellerSteamId, userId: box.sellerId }],
				kind: "market",
				now: at,
				session,
			});
			yield* tryFromPromise(
				() =>
					transfer(actor.userId, box.sellerId, "credits", box.price, {
						reason: "market.mysterybox.buy",
						ref: { id: box._id, type: "Mysterybox" },
						session,
					}),
				isInsufficientFunds
			);
			const copies = yield* releaseBoxItems(box, session, actor);
			yield* notifyEffect(
				[
					{
						category: "market",
						message: `${actor.name} has bought your bundle "${box.name}". Your wallet has been credited ${dollars(box.price)}.`,
						payload: { boxId: String(box._id), href: "/market/bundles" },
						recipientId: box.sellerId,
						title: "Bundle Sold",
						type: "market.mysterybox.sold",
					},
				],
				session
			);
			return { box, got: copies };
		})
	);
	return {
		got,
		id: String(sold._id),
		items: yield* boxContents(sold._id, actor.userId),
		name: sold.name,
		price: sold.price,
	};
});

export const buyMysterybox = (
	actor: Actor,
	boxId: Id,
	seenWear?: readonly SeenWear[]
) => runPromise(buyMysteryboxEffect(actor, boxId, seenWear));

/** (new) Creator withdraws an unsold box; the items go back to their inventory. */
export const cancelMysteryboxEffect = Effect.fn("market.cancelMysterybox")(
	function* (actor: Actor, boxId: Id) {
		return yield* transaction((session) =>
			Effect.gen(function* () {
				const at = yield* now;
				const box = yield* fromPromise(() =>
					MysteryboxModel.findOneAndUpdate(
						{
							_id: toObjectId(boxId),
							sellerId: actor.userId,
							status: "active",
						},
						{ $set: { closedAt: at, status: "cancelled" } },
						{ returnDocument: "before", session }
					).lean<BoxLean>()
				);
				if (!box) {
					return yield* marketFail(
						404,
						"NOT_FOUND",
						"That bundle is not for sale."
					);
				}
				yield* releaseBoxItems(box, session);
				return { id: String(box._id) };
			})
		);
	}
);

export const cancelMysterybox = (actor: Actor, boxId: Id) =>
	runPromise(cancelMysteryboxEffect(actor, boxId));
