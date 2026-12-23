// Read side of the item ownership history: one copy's page, and the latest
// movements of any copy of a store item. Reads only; the log is written by
// ./item-history.ts.
import {
	FOUND_HOWS,
	type HistoryEvent,
	type HistoryItem,
	type HistoryOwner,
	type ItemHistory,
	type ItemState,
	MOVE_EVENTS,
	OWNER_EVENTS,
	OWNERS_LIMIT,
	RECENT_MOVES_LIMIT,
	type RecentHistory,
	STAFF_ONLY_EVENTS,
} from "@hype/contracts/item-history";
import {
	InventoryItemModel,
	ItemDropModel,
	type ItemHistoryEntry,
	ItemHistoryModel,
	mongoose,
} from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";

import { bountyHeadViews, type StoredBountyHead } from "../bounty-heads/view";
import { bannedUserIds } from "./drops-views";
import { loadHistoryItems, UNKNOWN_ITEM } from "./history-items";
import {
	type HistoryPlayers,
	type HistoryViewer,
	isHistoryStaff,
	loadHistoryPlayers,
} from "./history-players";
import { giftViews, originOfSerial } from "./item-gifts";
import { sortSpec } from "./sort";

type ObjectId = mongoose.Types.ObjectId;
export type Entry = ItemHistoryEntry & { _id: ObjectId };

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const stateOf = (last: Entry): ItemState => {
	if (last.location === "market") {
		return "listed";
	}
	if (last.location === "bank") {
		return "staked";
	}
	if (last.location === "gone") {
		return last.event === "used" ? "used" : "destroyed";
	}
	return "held";
};

const str = (id: unknown): string | null => (id ? String(id) : null);

/**
 * One entry as the history shows it to a viewer: players come from
 * `loadHistoryPlayers` (masked as that viewer may see them), the reference
 * ids only for staff. Who made a staff grant is for staff; the buyer of a
 * gift is public. Shared by the item's page and the player's item ledger.
 */
export function historyEventOf(
	d: Entry,
	players: HistoryPlayers,
	items: Map<string, HistoryItem>,
	staff: boolean
): HistoryEvent {
	return {
		actor:
			d.origin === "staff" && !staff ? null : players.get(d.actorId ?? null),
		at: d.at.toISOString(),
		event: d.event,
		from: players.get(d.fromUserId ?? null),
		id: String(d._id),
		origin: d.origin ?? null,
		price: typeof d.price === "number" ? d.price : null,
		quantity: typeof d.quantity === "number" ? d.quantity : 1,
		recorded: d.recorded !== false,
		seq: d.seq,
		source: d.sourceItemId
			? (items.get(String(d.sourceItemId)) ?? UNKNOWN_ITEM(d.sourceItemId))
			: null,
		staff: staff
			? {
					actorId: str(d.actorId),
					fromUserId: str(d.fromUserId),
					refId: d.refId ?? null,
					refType: d.refType ?? null,
					rowId: str(d.rowId),
					toUserId: str(d.toUserId),
				}
			: null,
		to: players.get(d.toUserId ?? null),
		via: d.via ?? null,
	};
}

type OwnerEntry = Pick<Entry, "at" | "event" | "recorded" | "seq" | "toUserId">;

/** An owner span before the players are loaded. */
interface OwnerSpan {
	from: Date;
	how: HistoryOwner["how"];
	recorded: boolean;
	until: Date | null;
	userId: string | null;
}

/**
 * The owners of one copy, newest first, from its owner events newest first
 * (`created`, `sold`, `traded`, `won`). Each owner holds it until the next
 * owner event; the newest holds it until `goneAt` (used up or destroyed) or
 * still does. An owner event that hands the copy to the player who already
 * holds it does not start a new owner.
 */
export function ownerSpans(
	newestFirst: readonly OwnerEntry[],
	goneAt: Date | null
): OwnerSpan[] {
	const spans: OwnerSpan[] = [];
	let until = goneAt;
	for (const [index, entry] of newestFirst.entries()) {
		const userId = str(entry.toUserId);
		const older = newestFirst[index + 1];
		if (older && str(older.toUserId) === userId) {
			// Same owner as the event before it: one span, from the older date.
			continue;
		}
		spans.push({
			from: entry.at,
			how: entry.event as HistoryOwner["how"],
			recorded: entry.recorded !== false,
			until,
			userId,
		});
		until = entry.at;
	}
	return spans;
}

/**
 * One copy's papers: the item, where it is now, and its events newest first
 * (cursor paged). Null when no copy has this serial. Staff (mod and up) get
 * real names, the holds of staked copies and the reference ids; everybody
 * else gets private players masked, also as past owners.
 */
export async function getItemHistory(
	serial: number,
	viewer: HistoryViewer | null,
	page: { cursor?: string; limit: number }
): Promise<ItemHistory | null> {
	const staff = isHistoryStaff(viewer);
	const noHolds = { event: { $nin: [...STAFF_ONLY_EVENTS] } };
	const visible = staff ? {} : noHolds;
	const first = await ItemHistoryModel.findOne({ serial })
		.sort({ seq: 1 })
		.lean<Entry>();
	if (!first) {
		return null;
	}
	const [last, owners, ownerDocs, total, docs] = await Promise.all([
		// Holds count here: a copy a game holds is out of its owner's inventory.
		ItemHistoryModel.findOne({ serial }).sort({ seq: -1 }).lean<Entry>(),
		ItemHistoryModel.countDocuments({
			event: { $in: [...OWNER_EVENTS] },
			serial,
		}),
		// One more than shown, so the oldest shown owner knows if it repeats.
		ItemHistoryModel.find(
			{ event: { $in: [...OWNER_EVENTS] }, serial },
			{ at: 1, event: 1, recorded: 1, seq: 1, toUserId: 1 }
		)
			.sort({ seq: -1 })
			.limit(OWNERS_LIMIT + 1)
			.lean<OwnerEntry[]>(),
		ItemHistoryModel.countDocuments({ serial, ...visible }),
		ItemHistoryModel.find({
			serial,
			...visible,
			...cursorFilter(page.cursor, "seq", -1),
		})
			.sort({ seq: -1 })
			.limit(page.limit + 1)
			.lean<Entry[]>(),
	]);
	const current = last ?? first;
	const paged = cursorPage(docs, page.limit, (d) => ({ id: d._id, v: d.seq }));
	const spans = ownerSpans(
		ownerDocs,
		current.location === "gone" ? current.at : null
	).slice(0, OWNERS_LIMIT);
	const [players, items, gift, [head = null]] = await Promise.all([
		loadHistoryPlayers(
			[
				current.holderId,
				...paged.items.flatMap((d) => [d.fromUserId, d.toUserId, d.actorId]),
				...spans.map((o) => o.userId),
			],
			viewer
		),
		loadHistoryItems([first.itemId, ...paged.items.map((d) => d.sourceItemId)]),
		// The gift badge (#1053): the origin stored on the copy where it is now.
		originOfSerial(serial, current.location).then(
			async (origin) => (await giftViews([origin], viewer))[0] ?? null
		),
		// A Bounty Head (#52) never leaves its inventory row.
		InventoryItemModel.findOne({ serial }, { bountyHead: 1 })
			.lean<{ bountyHead?: StoredBountyHead | null }>()
			.then((row) => bountyHeadViews([row?.bountyHead])),
	]);
	const events = paged.items.map((d) =>
		historyEventOf(d, players, items, staff)
	);
	const item = items.get(String(first.itemId));
	return {
		events,
		gift,
		head,
		item: item ?? { ...UNKNOWN_ITEM(first.itemId), description: "" },
		nextCursor: paged.nextCursor,
		owners: spans.map((o) => ({
			from: o.from.toISOString(),
			how: o.how,
			player: players.get(o.userId),
			recorded: o.recorded,
			until: o.until ? o.until.toISOString() : null,
		})),
		serial,
		state: {
			holder: players.get(current.holderId),
			kind: stateOf(current),
			since: current.at.toISOString(),
		},
		stats: {
			complete: first.recorded !== false,
			events: total,
			foundAt: first.at.toISOString(),
			owners,
		},
	};
}

/**
 * Latest sales, trades and wins of any copy of one store item, with the
 * week's counts. Viewer-independent (cacheable): private players are masked
 * for everybody. Null when the store item does not exist.
 */
export async function recentHistory(
	storeItemId: string,
	now: Date = new Date()
): Promise<RecentHistory | null> {
	const itemId = new mongoose.Types.ObjectId(storeItemId);
	const items = await loadHistoryItems([itemId]);
	const item = items.get(storeItemId);
	if (!item) {
		return null;
	}
	const weekAgo = new Date(now.getTime() - WEEK_MS);
	const moves = { event: { $in: [...MOVE_EVENTS] }, itemId };
	const banned = await bannedUserIds();
	const [docs, movedThisWeek, dropped] = await Promise.all([
		ItemHistoryModel.find(moves)
			.sort(sortSpec(["at", -1], ["_id", -1]))
			.limit(RECENT_MOVES_LIMIT)
			.lean<Entry[]>(),
		ItemHistoryModel.countDocuments({ ...moves, at: { $gte: weekAgo } }),
		ItemDropModel.aggregate<{ n: number }>([
			{
				$match: {
					_id: {
						$gte: mongoose.Types.ObjectId.createFromTime(
							Math.floor(weekAgo.getTime() / 1000)
						),
					},
					// Copies found by luck or play; gifts are not finds (#1061).
					how: { $in: [...FOUND_HOWS] },
					itemId,
					...(banned.length ? { userId: { $nin: banned } } : {}),
				},
			},
			{ $group: { _id: null, n: { $sum: "$quantity" } } },
		]),
	]);
	const players = await loadHistoryPlayers(
		docs.flatMap((d) => [d.fromUserId, d.toUserId]),
		null
	);
	const { description: _description, ...view } = item;
	return {
		droppedThisWeek: dropped[0]?.n ?? 0,
		item: view,
		items: docs.map((d) => ({
			at: d.at.toISOString(),
			event: d.event,
			from: players.get(d.fromUserId ?? null),
			id: String(d._id),
			price: typeof d.price === "number" ? d.price : null,
			serial: d.serial,
			to: players.get(d.toUserId ?? null),
			via: d.via ?? null,
		})),
		movedThisWeek,
	};
}
