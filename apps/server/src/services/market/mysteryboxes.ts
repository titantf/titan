// Player-created mystery boxes (legacy mysterybox / mysterybox_item:
// load_mysteryboxes.php, load_inventory_items_for_mysterybox.php,
// new_mysterybox.php, buy_mysterybox.php). A box holds its items (see
// ../inventory/holds.ts): they leave the seller's inventory when the box is
// made and go to the buyer's inventory, or back to the seller's on withdraw.

import {
	type BoxContent,
	MYSTERYBOX_MAX_ITEMS,
	type MysteryboxDetail,
	type Mysterybox as MysteryboxView,
	type StakeItem,
} from "@hype/contracts/market";
import type { SearchedPage } from "@hype/contracts/pagination";
import { ActivityModel, MysteryboxItemModel, MysteryboxModel } from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { cursorPage } from "@hype/db/lib/pagination";
import { transfer } from "@hype/db/lib/wallet";
import { Effect } from "effect";

import { fromPromise, tryFromPromise } from "../../lib/effect/promise";
import { runPromise } from "../../lib/effect/runtime";
import { now, transaction } from "../../lib/effect/services";
import {
	LIST_SEARCH_MAX_TIME_MS,
	rowWordsFilter,
	searchWords,
	underSearchCap,
} from "../core/list-search";
import { peopleByWord } from "../core/list-search-people";
import { searchedRows } from "../core/list-search-total";
import {
	awardHeldItems,
	holdItems,
	InventoryError,
	releaseHeldItems,
	stakeableRows,
} from "../inventory";

import {
	type Actor,
	cursorFilterEffect,
	dollars,
	type Id,
	isInsufficientFunds,
	loadItemViewsEffect,
	loadUserSummariesEffect,
	MarketError,
	marketFail,
	matchesSearch,
	notifyEffect,
	type ObjectId,
	type Session,
	toObjectId,
	unknownUser,
} from "./common";
import { transferAllowedEffect } from "./transfer-guard";

export const boxRef = (boxId: ObjectId) => ({
	refId: boxId,
	refType: "Mysterybox",
});

export interface BoxLean {
	_id: ObjectId;
	buyerId?: ObjectId | null;
	createdAt: Date;
	message?: string;
	name: string;
	price: number;
	sellerId: ObjectId;
	sellerSteamId?: string | null;
	status: string;
}

const toBoxViews = Effect.fnUntraced(function* (docs: BoxLean[]) {
	const ids = docs.map((d) => d._id);
	const [users, counts] = yield* Effect.all(
		[
			loadUserSummariesEffect(docs.map((d) => d.sellerId)),
			fromPromise(() =>
				MysteryboxItemModel.aggregate<{ _id: ObjectId; n: number }>([
					{ $match: { boxId: { $in: ids } } },
					{ $group: { _id: "$boxId", n: { $sum: 1 } } },
				])
			),
		],
		{ concurrency: "unbounded" }
	);
	const countById = new Map(counts.map((c) => [String(c._id), c.n]));
	return docs.map(
		(d): MysteryboxView => ({
			createdAt: createdIsoOf(d),
			id: String(d._id),
			itemCount: countById.get(String(d._id)) ?? 0,
			message: d.message ?? "",
			name: d.name,
			price: d.price,
			seller: users.get(String(d.sellerId)) ?? unknownUser(d.sellerId),
			status: d.status,
		})
	);
});

/** Box fields a search reads (the seller's name and SteamID are matched apart). */
const BOX_SEARCH_FIELDS = ["name", "message"];

/**
 * load_mysteryboxes.php: unsold boxes, newest first (cursor on createdAt).
 * `q` keeps boxes with every word in the name, the message or the seller's
 * name or SteamID; the first page of a search also counts the matches.
 */
export const listMysteryboxesEffect = Effect.fn("market.listMysteryboxes")(
	function* (cursor?: string, limit = 24, q = "") {
		const after = yield* cursorFilterEffect(cursor, "createdAt", -1);
		const active: Record<string, unknown> = { status: "active" };
		const words = searchWords(q);
		const { docs, total } = yield* fromPromise(() =>
			underSearchCap(words, async () => {
				// Unsold boxes are a small set: the regex and the sellers stay bounded.
				const sellers =
					words.length > 0
						? await MysteryboxModel.distinct("sellerId", active).maxTimeMS(
								LIST_SEARCH_MAX_TIME_MS
							)
						: [];
				const people = await peopleByWord(words, sellers, "userId");
				const match = {
					$and: [
						active,
						rowWordsFilter(words, {
							fields: BOX_SEARCH_FIELDS,
							people,
							peopleFields: ["sellerId"],
						}),
					],
				};
				return await searchedRows(words, cursor, {
					count: () =>
						MysteryboxModel.countDocuments(match).maxTimeMS(
							LIST_SEARCH_MAX_TIME_MS
						),
					rows: () =>
						MysteryboxModel.find({ $and: [match, after] })
							.sort([
								["createdAt", -1],
								["_id", -1],
							])
							.limit(limit + 1)
							.maxTimeMS(LIST_SEARCH_MAX_TIME_MS)
							.lean<BoxLean[]>(),
				});
			})
		);
		const page = cursorPage(docs, limit, (d) => ({
			id: d._id,
			v: d.createdAt,
		}));
		const boxes: SearchedPage<MysteryboxView> = {
			items: yield* toBoxViews(page.items),
			nextCursor: page.nextCursor,
			...total,
		};
		return boxes;
	}
);

export const listMysteryboxes = (
	cursor?: string,
	limit = 24,
	q = ""
): Promise<SearchedPage<MysteryboxView>> =>
	runPromise(listMysteryboxesEffect(cursor, limit, q));

/**
 * load_inventory_items_for_mysterybox.php: the caller's inventory items a new
 * box can hold, by name. `id` is the inventory row.
 */
export const stakeItemsForBoxEffect = Effect.fn("market.stakeItemsForBox")(
	function* (userId: Id, search?: string) {
		const rows = yield* fromPromise(() => stakeableRows(toObjectId(userId)));
		const items = yield* loadItemViewsEffect(rows.map((r) => r.itemId));
		return rows
			.flatMap((r): StakeItem[] => {
				const item = items.get(String(r.itemId));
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
			return yield* marketFail(
				400,
				"MISSING_NAME",
				"Give your mystery box a name."
			);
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
				"Add at least one item to the box."
			);
		}
		if (ids.length > MYSTERYBOX_MAX_ITEMS) {
			return yield* marketFail(
				400,
				"MAX_ITEMS",
				`A mystery box can hold at most ${MYSTERYBOX_MAX_ITEMS} items.`
			);
		}
		return yield* transaction((session) =>
			Effect.gen(function* () {
				yield* transferAllowedEffect({ actor, kind: "market", session });
				const [box] = yield* fromPromise(() =>
					MysteryboxModel.create(
						[
							{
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
					return yield* Effect.die(new Error("Mystery box insert failed"));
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
 * held by anything else are never touched.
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
	if (newOwner) {
		yield* fromPromise(() =>
			awardHeldItems(boxRef(box._id), newOwner, session, {
				event: "sold",
				scope,
			})
		);
	} else {
		yield* fromPromise(() => releaseHeldItems(boxRef(box._id), session, scope));
	}
});

const boxContents = Effect.fnUntraced(function* (boxId: ObjectId) {
	const rows = yield* fromPromise(() =>
		MysteryboxItemModel.find({ boxId }).sort({ position: 1 }).lean()
	);
	const items = yield* loadItemViewsEffect(
		rows.flatMap((r) => (r.itemId ? [r.itemId] : []))
	);
	return rows.map(
		(r): BoxContent => ({
			id: String(r.bankItemId),
			item: r.itemId ? (items.get(String(r.itemId)) ?? null) : null,
			position: r.position ?? 0,
		})
	);
});

/** buy_mysterybox.php: pay the creator, move the box's items to the buyer's inventory. */
export const buyMysteryboxEffect = Effect.fn("market.buyMysterybox")(function* (
	actor: Actor,
	boxId: Id
) {
	const result = yield* transaction((session) =>
		Effect.gen(function* () {
			const at = yield* now;
			const box = yield* fromPromise(() =>
				MysteryboxModel.findOneAndUpdate(
					{ _id: toObjectId(boxId), status: "active" },
					{ $set: { buyerId: actor.userId, closedAt: at, status: "sold" } },
					{ returnDocument: "before", session }
				).lean<BoxLean>()
			);
			if (!box) {
				return yield* marketFail(
					409,
					"SOLD",
					"The mystery box you were trying to purchase has already been purchased by someone else."
				);
			}
			if (String(box.sellerId) === String(actor.userId)) {
				return yield* marketFail(
					409,
					"OWN_BOX",
					"You cannot buy your own mystery box."
				);
			}
			yield* transferAllowedEffect({
				actor,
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
			yield* releaseBoxItems(box, session, actor);
			yield* notifyEffect(
				[
					{
						category: "market",
						message: `${actor.name} has bought your mystery box "${box.name}". Your wallet has been credited ${dollars(box.price)}.`,
						payload: { boxId: String(box._id) },
						recipientId: box.sellerId,
						title: "Mystery Box Sold",
						type: "market.mysterybox.sold",
					},
				],
				session
			);
			return box;
		})
	);
	return {
		id: String(result._id),
		items: yield* boxContents(result._id),
		name: result.name,
		price: result.price,
	};
});

export const buyMysterybox = (actor: Actor, boxId: Id) =>
	runPromise(buyMysteryboxEffect(actor, boxId));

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
						"That mystery box is not for sale."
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

/** Box detail; contents only for the buyer or the creator. */
export const getMysteryboxEffect = Effect.fn("market.getMysterybox")(function* (
	boxId: Id,
	viewerId: Id | null
) {
	const box = yield* fromPromise(() =>
		MysteryboxModel.findById(toObjectId(boxId)).lean<BoxLean>()
	);
	if (!box) {
		return yield* marketFail(404, "NOT_FOUND", "Mystery box not found.");
	}
	const [view] = yield* toBoxViews([box]);
	if (!view) {
		return yield* marketFail(404, "NOT_FOUND", "Mystery box not found.");
	}
	const viewer = viewerId ? String(viewerId) : null;
	const canSee =
		viewer !== null &&
		(viewer === String(box.sellerId) ||
			(box.buyerId ? viewer === String(box.buyerId) : false));
	const detail: MysteryboxDetail = {
		...view,
		contents: canSee ? yield* boxContents(box._id) : null,
		isBuyer: viewer !== null && viewer === String(box.buyerId ?? ""),
	};
	return detail;
});

export const getMysterybox = (
	boxId: Id,
	viewerId: Id | null
): Promise<MysteryboxDetail> =>
	runPromise(getMysteryboxEffect(boxId, viewerId));
