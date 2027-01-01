// The items on the table of a live trade (#535), as its two players see them.
//
// Ready and Confirm name the version of the table a page shows. So a page may
// only get an item together with the version that knows how it looks: what is
// shown is compared with `looks`, from the same read (`matchedTable`).
import { SEATS } from "@hype/contracts/live-trade-rules";
import type { TradeItem } from "@hype/contracts/live-trades";
import type { MarketItem } from "@hype/contracts/market";
import { InventoryItemModel } from "@hype/db";

import { runPromise } from "../../lib/effect/runtime";
import {
	COPY_FIELDS,
	copyViews,
	type StoredCopy,
} from "../inventory/item-copies";

import { asCopy, type Id, loadItemViews, type ObjectId } from "./common";
import { marketPrices } from "./item-prices";
import { isChanged, settleNow } from "./live-trade-checks";
import { LOOK_FIELDS, lookOf, remembered } from "./live-trade-looks";
import {
	loadTable,
	saveTable,
	seatId,
	type TableRow,
	tableBusy,
} from "./live-trade-store";

interface PlacedItem {
	inventoryItemId: string;
	item: MarketItem;
	/** The item inside, "" when the viewer sees a present. */
	itemId: string;
	lockReason?: string;
}

/** Adds what each item is worth. A present does not tell. */
export async function valued(
	items: readonly PlacedItem[]
): Promise<TradeItem[]> {
	const prices = await marketPrices(
		items.flatMap(({ itemId }) => (itemId ? [itemId] : []))
	);
	return items.map(({ inventoryItemId, item, itemId, lockReason }) => {
		const price = itemId ? prices.get(itemId) : undefined;
		// A price in gems (#233) counts for what the gems are worth in credits.
		const worth = item.shopValue ?? item.price;
		const shop = itemId && worth > 0 ? worth : null;
		return {
			inventoryItemId,
			item,
			...(lockReason ? { lockReason } : {}),
			tradable: !lockReason,
			value: price?.cents ?? shop,
			valueSource: price?.source ?? (shop === null ? null : "shop"),
		};
	});
}

/** A stored copy with everything its view and its look are read from. */
type SeenCopy = StoredCopy & Record<string, unknown> & { _id: ObjectId };

/** Whole fields: a part ("weapon.title") next to its field is refused. */
const SEEN_FIELDS = Object.fromEntries(
	[...Object.keys(LOOK_FIELDS), ...Object.keys(COPY_FIELDS)].map((path) => [
		path.split(".")[0],
		1,
	])
);

/**
 * Every item on the table and what was taken off it, while one of the two
 * has it: a new owner's item is not theirs to see.
 */
async function copiesAt(row: TableRow): Promise<SeenCopy[]> {
	const { events, sides } = row.state;
	const ids = new Set([
		...SEATS.flatMap((seat) => sides[seat].items),
		...events.flatMap((e) => ("itemId" in e ? [e.itemId] : [])),
	]);
	if (ids.size === 0) {
		return [];
	}
	return await InventoryItemModel.find(
		{ _id: { $in: [...ids] }, userId: { $in: [row.redId, row.bluId] } },
		SEEN_FIELDS
	).lean<SeenCopy[]>();
}

/**
 * Whether each item on the table is its player's and looks as remembered. New
 * kills are remembered before they are shown, so they cannot leave unseen.
 */
function isAsRemembered(row: TableRow, copies: readonly SeenCopy[]): boolean {
	const byId = new Map(copies.map((copy) => [String(copy._id), copy]));
	return SEATS.every((seat) =>
		row.state.sides[seat].items.every((id) => {
			const copy = byId.get(id);
			return (
				copy !== undefined &&
				String(copy.userId) === String(seatId(row, seat)) &&
				remembered(row.looks[id], lookOf(copy)) === row.looks[id]
			);
		})
	);
}

/** Times the table is read again while an item on it keeps changing. */
const TRIES = 5;

/**
 * The table and its items as one picture. An item that changed since the
 * table last looked is told to the table first: that gives it a new version
 * and takes Ready away, so nobody agrees to a look under an old version. A
 * closed table is a record and stays as it is.
 */
export async function matchedTable(
	table: TableRow
): Promise<{ copies: SeenCopy[]; row: TableRow }> {
	let row = table;
	for (let tries = 0; tries < TRIES; tries += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: each try looks at what the one before wrote
		const copies = await copiesAt(row);
		if (!row.open || isAsRemembered(row, copies)) {
			return { copies, row };
		}
		const next = await settleNow(row, Date.now());
		if (isChanged(row, next)) {
			// Null: a press was faster. The newer table is read either way.
			await saveTable(row, next);
		}
		row = (await loadTable(row._id)) ?? row;
	}
	return await runPromise(tableBusy);
}

/** These copies as `viewerId` sees them, with what each is worth. */
export async function itemViews(
	copies: readonly SeenCopy[],
	viewerId: Id
): Promise<TradeItem[]> {
	const [views, seen] = await Promise.all([
		loadItemViews(copies.map((copy) => copy.itemId)),
		copyViews(copies, viewerId),
	]);
	return valued(
		copies.flatMap((copy, i) => {
			const item = asCopy(views.get(String(copy.itemId)), seen[i]);
			return item
				? [{ inventoryItemId: String(copy._id), item, itemId: item.id }]
				: [];
		})
	);
}
