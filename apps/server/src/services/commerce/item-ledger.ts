// A player's item ledger: every item history entry the player is part of
// (the copies they received, gave, sold, listed, staked or used up), newest
// first, next to the wallet ledger (./ledger.ts). Read-only: the entries are
// the item ownership history, written in the same transaction as each move
// by services/inventory/item-history.ts. Served by the
// `{ userIds, at, _id }` index of item_history.
import type {
	ItemLedgerGroup,
	ItemLedgerRow,
} from "@hype/contracts/item-ledger";
import type { CursorPage } from "@hype/contracts/pagination";
import { ItemHistoryModel, mongoose } from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";

import { loadHistoryItems, UNKNOWN_ITEM } from "../inventory/history-items";
import {
	type HistoryViewer,
	isHistoryStaff,
	loadHistoryPlayers,
} from "../inventory/history-players";
import { type Entry, historyEventOf } from "../inventory/history-views";
import {
	itemGroupFilter,
	itemLedgerDirection,
	itemLedgerGroup,
} from "./item-ledger-groups";
import { assertRange, LEDGER_MAX_TIME_MS } from "./ledger";

export interface ItemLedgerQuery {
	cursor?: string;
	from?: Date;
	kind?: ItemLedgerGroup;
	limit: number;
	to?: Date;
}

/**
 * One player's item ledger page. The `userIds` filter is always applied, so
 * a cursor copied from another player pages this player's entries only.
 * Players are shown as `viewer` may see them (a private counterpart stays
 * "A private player" for the player themself); staff (mod and up) also get
 * the reference ids and the trade id of every move.
 */
export async function listItemLedger(
	userId: string,
	query: ItemLedgerQuery,
	viewer: HistoryViewer
): Promise<CursorPage<ItemLedgerRow>> {
	assertRange(query.from, query.to);
	const filter: Record<string, unknown> = {
		userIds: new mongoose.Types.ObjectId(userId),
	};
	if (query.from || query.to) {
		filter.at = {
			...(query.from ? { $gte: query.from } : {}),
			...(query.to ? { $lte: query.to } : {}),
		};
	}
	const and: Record<string, unknown>[] = [];
	if (query.kind) {
		and.push(itemGroupFilter(query.kind));
	}
	const after = cursorFilter(query.cursor, "at", -1);
	if (Object.keys(after).length > 0) {
		and.push(after);
	}
	if (and.length > 0) {
		filter.$and = and;
	}
	const docs = await ItemHistoryModel.find(filter)
		.sort({ at: -1, _id: -1 })
		.limit(query.limit + 1)
		.maxTimeMS(LEDGER_MAX_TIME_MS)
		.lean<Entry[]>();
	const page = cursorPage(docs, query.limit, (d) => ({ id: d._id, v: d.at }));
	const [players, items] = await Promise.all([
		loadHistoryPlayers(
			page.items.flatMap((d) => [d.fromUserId, d.toUserId, d.actorId]),
			viewer
		),
		loadHistoryItems(page.items.flatMap((d) => [d.itemId, d.sourceItemId])),
	]);
	const staff = isHistoryStaff(viewer);
	return {
		items: page.items.map((d) => {
			const { description: _description, ...item } =
				items.get(String(d.itemId)) ??
				({ ...UNKNOWN_ITEM(d.itemId), description: "" } as const);
			return {
				...historyEventOf(d, players, items, staff),
				direction: itemLedgerDirection(d, userId),
				group: itemLedgerGroup(d),
				item,
				serial: d.serial,
				tradeId: d.refType === "TradeOffer" && d.refId ? d.refId : null,
			};
		}),
		nextCursor: page.nextCursor,
	};
}
