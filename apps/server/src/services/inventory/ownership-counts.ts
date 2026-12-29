// How many of each item a player has now and has ever had (#1666).
//
// Worked out from the items and the item history when it is asked for;
// nothing is stored, and only a long history is kept in memory until its next
// entry (long-histories.ts). A total is the number of different copies that can be
// proven to have been theirs:
//
//   1. every copy in the inventory (most have not moved since the history
//      began, so they have no entry yet);
//   2. every serial of the history that was theirs and is not in the
//      inventory: one serial counts once, however often it comes back;
//   3. copies held or listed on the market since before the history;
//   4. items slotted into the book before the history (one copy each).
//
// Moving a copy that has no serial gives it one with a first entry naming its
// holder, so a copy goes from 1 to 2 and the total stays. The history is
// append-only, so a total never goes down.
import type { ItemOwnership } from "@hype/contracts/inventory";
import {
	BankItemModel,
	CollectionSlotModel,
	InventoryItemModel,
	ItemHistoryModel,
	MarketListingModel,
	type mongoose,
} from "@hype/db";

import { keepLongHistories } from "./long-histories";
import { oid, ownedCounts } from "./owned-counts";

type ObjectId = mongoose.Types.ObjectId;
type Id = string | ObjectId;
type Counts = Map<string, number>;

interface CountInput {
	/** Only this item. */
	itemId?: Id;
	/** Who looks. A present someone else wrapped is no copy to them. */
	viewerId: Id | null;
}

interface HistoryCount {
	_id: ObjectId;
	broken: number;
	/** Serials that were theirs and are not in the inventory. */
	gone: number;
	/** They held a copy that somebody else may have wrapped before. */
	received: boolean;
	/** An entry says a copy of theirs went into the book. */
	slotted: boolean;
}

/** What the history says of the player's serials, added up per item. */
function historyCounts(userId: ObjectId, itemId?: ObjectId) {
	const is = (field: string, value: unknown) => ({
		$eq: [`$${field}`, value],
	});
	const stages = [
		{ $match: { ...(itemId ? { itemId } : {}), userIds: userId } },
		{
			$group: {
				_id: "$serial",
				// A weapon counts for the player who had it when it broke, once,
				// repaired or not. One that was thrown away at zero broke too.
				broken: {
					$max: {
						$or: [
							{ $and: [is("event", "broken"), is("holderId", userId)] },
							{
								$and: [
									is("event", "destroyed"),
									is("via", "worn-out"),
									is("fromUserId", userId),
								],
							},
						],
					},
				},
				itemId: { $first: "$itemId" },
				last: {
					$top: {
						output: {
							event: "$event",
							holderId: "$holderId",
							location: "$location",
						},
						sortBy: { seq: -1 },
					},
				},
				// Only a copy with an earlier entry can have been wrapped before.
				received: {
					$max: { $and: [is("holderId", userId), { $gt: ["$seq", 0] }] },
				},
				// An item back for one the game did not deliver is no new copy.
				refunded: {
					$max: {
						$and: [
							is("event", "created"),
							is("origin", "refund"),
							is("toUserId", userId),
						],
					},
				},
				// `used` was written while slotting still used the copy up (#1821).
				slotted: {
					$max: {
						$and: [
							is("via", "collection"),
							{
								$or: [
									{ $and: [is("event", "banked"), is("holderId", userId)] },
									{ $and: [is("event", "used"), is("fromUserId", userId)] },
								],
							},
						],
					},
				},
				theirs: {
					$max: { $or: [is("toUserId", userId), is("holderId", userId)] },
				},
			},
		},
		{
			$set: {
				// A copy a gift parcel holds reads "inventory" too, after `locked`.
				here: {
					$and: [
						is("last.holderId", userId),
						is("last.location", "inventory"),
						{ $ne: ["$last.event", "locked"] },
					],
				},
			},
		},
		{
			$group: {
				_id: "$itemId",
				broken: { $sum: { $cond: ["$broken", 1, 0] } },
				// The row of a copy that is here counts already.
				gone: {
					$sum: {
						$cond: [
							"$refunded",
							{ $cond: ["$here", -1, 0] },
							{ $cond: [{ $and: ["$theirs", { $not: ["$here"] }] }, 1, 0] },
						],
					},
				},
				received: { $max: "$received" },
				slotted: { $max: "$slotted" },
			},
		},
	] as mongoose.PipelineStage[];
	return ItemHistoryModel.aggregate<HistoryCount>(stages).exec();
}

/** The same for every item of the player: the whole history. */
const wholeHistoryCounts = keepLongHistories((userId: ObjectId) =>
	historyCounts(userId)
);

/** Copies held by a game or listed since before they had a serial, per item. */
async function heldBeforeHistory(
	userId: ObjectId,
	itemId?: ObjectId
): Promise<Counts> {
	const only = itemId ? { itemId } : {};
	const perItem = { $group: { _id: "$itemId", n: { $sum: 1 } } };
	const [held, listed] = await Promise.all([
		BankItemModel.aggregate<{ _id: ObjectId; n: number }>([
			{ $match: { ...only, deleted: false, serial: null, userId } },
			perItem,
		]),
		MarketListingModel.aggregate<{ _id: ObjectId; n: number }>([
			{
				$match: {
					...only,
					sellerId: userId,
					"snapshot.serial": null,
					status: "active",
				},
			},
			perItem,
		]),
	]);
	const counts: Counts = new Map();
	for (const { _id, n } of [...held, ...listed]) {
		add(counts, _id, n);
	}
	return counts;
}

const add = (counts: Counts, itemId: unknown, n: number) => {
	const key = String(itemId);
	counts.set(key, (counts.get(key) ?? 0) + n);
};

/** Presents in the inventory the viewer must not know the content of. */
async function hiddenPresents(
	userId: ObjectId,
	viewerId: Id | null,
	itemId?: ObjectId
): Promise<Counts> {
	const rows = await InventoryItemModel.find(
		{
			...(itemId ? { itemId } : {}),
			userId,
			"wrap.by": {
				$type: "objectId" as const,
				...(viewerId ? { $ne: oid(viewerId) } : {}),
			},
		},
		{ itemId: 1 }
	).lean();
	const counts: Counts = new Map();
	for (const row of rows) {
		add(counts, row.itemId, 1);
	}
	return counts;
}

/**
 * How many of each item the player has now, the `now` of `ownershipCounts`,
 * without reading the history: for some players that is 30,000 entries.
 */
export async function copiesNow(user: Id, viewerId: Id | null) {
	const userId = oid(user);
	const [rows, hidden] = await Promise.all([
		ownedCounts(InventoryItemModel, userId),
		hiddenPresents(userId, viewerId),
	]);
	const counts: Counts = new Map();
	for (const [id, n] of rows) {
		const now = n - (hidden.get(id) ?? 0);
		if (now > 0) {
			counts.set(id, now);
		}
	}
	return counts;
}

interface WrapEntry {
	event: string;
	holderId: ObjectId | null;
	itemId: ObjectId;
	serial: number;
}

/**
 * Copies the player only ever had as a present someone else wrapped, per
 * item: a total with them in it would tell what is inside. One the player
 * had open at any time (before it was wrapped, or after) is not among them.
 */
async function neverOpened(
	userId: ObjectId,
	itemIds: ObjectId[]
): Promise<Counts> {
	const counts: Counts = new Map();
	if (itemIds.length === 0) {
		return counts;
	}
	const wrapped = await ItemHistoryModel.distinct("serial", {
		event: "wrapped",
		holderId: { $ne: userId },
		itemId: { $in: itemIds },
	});
	if (wrapped.length === 0) {
		return counts;
	}
	const touched = await ItemHistoryModel.distinct("serial", {
		serial: { $in: wrapped },
		userIds: userId,
	});
	const entries = await ItemHistoryModel.find(
		{ serial: { $in: touched } },
		{ _id: 0, event: 1, holderId: 1, itemId: 1, serial: 1 }
	)
		.sort({ seq: 1, serial: 1 })
		.lean<WrapEntry[]>();
	const player = String(userId);
	const wrapper = new Map<number, string>();
	const had = new Map<number, ObjectId>();
	const open = new Set<number>();
	for (const { event, holderId, itemId, serial } of entries) {
		if (event === "wrapped") {
			wrapper.set(serial, String(holderId));
		} else if (event === "unwrapped") {
			wrapper.delete(serial);
		}
		if (String(holderId) === player) {
			had.set(serial, itemId);
			if ((wrapper.get(serial) ?? player) === player) {
				open.add(serial);
			}
		}
	}
	for (const [serial, itemId] of had) {
		if (!open.has(serial)) {
			add(counts, itemId, 1);
		}
	}
	return counts;
}

/**
 * The counts of every item the player has or had, by item id. An item that is
 * not in the map was never theirs, as far as can be proven.
 */
export async function ownershipCounts(
	user: Id,
	{ itemId: item, viewerId }: CountInput
): Promise<Map<string, ItemOwnership>> {
	const userId = oid(user);
	const itemId = item ? oid(item) : undefined;
	const only = itemId ? [itemId] : undefined;
	const [rows, hidden, slots, held, history] = await Promise.all([
		ownedCounts(InventoryItemModel, userId, only),
		hiddenPresents(userId, viewerId, itemId),
		ownedCounts(CollectionSlotModel, userId, only),
		heldBeforeHistory(userId, itemId),
		itemId ? historyCounts(userId, itemId) : wholeHistoryCounts(userId),
	]);
	const presents = await neverOpened(
		userId,
		history.flatMap(({ _id, received }) => (received ? [_id] : []))
	);
	const past = new Map(history.map((entry) => [String(entry._id), entry]));
	const counts = new Map<string, ItemOwnership>();
	for (const id of new Set([
		...rows.keys(),
		...slots.keys(),
		...held.keys(),
		...past.keys(),
	])) {
		const before = past.get(id);
		const mine = rows.get(id) ?? 0;
		const now = mine - (hidden.get(id) ?? 0);
		const total =
			mine +
			(before?.gone ?? 0) +
			(held.get(id) ?? 0) +
			(before?.slotted ? 0 : (slots.get(id) ?? 0)) -
			(presents.get(id) ?? 0);
		if (total > 0 || now > 0) {
			counts.set(id, {
				broken: before?.broken ?? 0,
				now,
				total: Math.max(total, now),
			});
		}
	}
	return counts;
}

/** The counts of one item (all zero when it was never theirs). */
export async function itemOwnership(
	user: Id,
	itemId: Id,
	viewerId: Id | null
): Promise<ItemOwnership> {
	const counts = await ownershipCounts(user, { itemId, viewerId });
	return counts.get(String(itemId)) ?? { broken: 0, now: 0, total: 0 };
}
