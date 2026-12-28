// What the items' own history tells (#1622), for items no shop, pool or
// reward table names: every new copy is written down with where it came from
// (item_history, "created"), so an old item can still say "Was a drop" or name
// the chest it came out of. Copies staff gave, refunds and imports tell
// nothing about how players got the item, so they are left out.
import { type CatalogSource, catalogHref } from "@hype/contracts/item-catalog";
import { ItemHistoryModel } from "@hype/db";

import { cleanItemName } from "../commerce/items";
import { cached } from "../stats/cache";
import type { CatalogDoc } from "./view";
import {
	addWay,
	makeWay,
	newWayTable,
	type RowId,
	type WayTable,
} from "./ways";

const DAY_MS = 86_400_000;
/** A source that gave a copy this recently still does. */
export const HISTORY_FRESH_MS = 30 * DAY_MS;
/** Old copies do not change: one read of the history lasts this long. */
const HISTORY_TTL_MS = 10 * 60_000;

const ORIGINS = ["chest", "craft", "drop", "event", "reward", "shop"] as const;
type Origin = (typeof ORIGINS)[number];

/** What each origin is called while it gives the item, and after. */
const ORIGIN_WORDS: Record<
	Origin,
	{ now: string; past: string; source: CatalogSource }
> = {
	chest: { now: "Chests", past: "Was in a chest", source: "chest" },
	craft: { now: "Crafting", past: "Was crafted", source: "craft" },
	drop: { now: "Drops", past: "Was a drop", source: "drop" },
	event: { now: "Events", past: "Was given in an event", source: "event" },
	reward: { now: "Rewards", past: "Was a reward", source: "reward" },
	shop: { now: "Shop", past: "Was sold in the Shop", source: "shop" },
};

interface HistoryRow {
	_id: { itemId: RowId; origin: Origin };
	last: Date;
	/** The containers copies came out of. */
	sources: RowId[];
}

export type HistoryReader = (
	itemIds: readonly RowId[]
) => Promise<HistoryRow[]>;

/** The history of these items as it is now. */
export const readHistory: HistoryReader = (itemIds: readonly RowId[]) =>
	ItemHistoryModel.aggregate<HistoryRow>([
		{
			$match: {
				event: "created",
				itemId: { $in: [...itemIds] },
				origin: { $in: [...ORIGINS] },
			},
		},
		{
			$group: {
				_id: { itemId: "$itemId", origin: "$origin" },
				last: { $max: "$at" },
				sources: { $addToSet: "$sourceItemId" },
			},
		},
	]);

/**
 * One read of the history that every snapshot shares for a while. An item
 * that was not asked for then, such as one made since, is read on its own
 * (#3722).
 */
async function sharedHistory(itemIds: readonly RowId[]): Promise<HistoryRow[]> {
	const { asked, rows } = await cached(
		"items:catalog:history",
		HISTORY_TTL_MS,
		async () => ({
			asked: new Set(itemIds.map(String)),
			rows: await readHistory(itemIds),
		})
	);
	const later = itemIds.filter((id) => !asked.has(String(id)));
	return later.length > 0 ? [...rows, ...(await readHistory(later))] : rows;
}

/** The ways `rows` tell. `docs`: every definition, for the chests' names. */
export function waysOfHistory(
	rows: readonly HistoryRow[],
	docs: ReadonlyMap<string, CatalogDoc>,
	now: Date
): WayTable {
	const table = newWayTable();
	for (const { _id, last, sources } of rows) {
		const words = ORIGIN_WORDS[_id.origin];
		const retired = Boolean(docs.get(String(_id.itemId))?.retiredAt);
		const fresh = !retired && now.getTime() - last.getTime() < HISTORY_FRESH_MS;
		const state = fresh ? "now" : "past";
		const boxes = sources
			.map((id) => docs.get(String(id)))
			.filter((doc) => doc !== undefined);
		if (_id.origin !== "chest" || boxes.length === 0) {
			addWay(table, _id.itemId, makeWay(words.source, words[state], { state }));
			continue;
		}
		for (const box of boxes) {
			const name = cleanItemName(box.name);
			addWay(
				table,
				_id.itemId,
				makeWay("chest", fresh ? name : `Was in the ${name}`, {
					href: catalogHref({
						id: String(box._id),
						legacyId: typeof box.legacyId === "number" ? box.legacyId : null,
						name,
					}),
					state,
				})
			);
		}
	}
	return table;
}

/** The history of the items nothing else names. */
export async function historyWays(
	itemIds: readonly RowId[],
	docs: ReadonlyMap<string, CatalogDoc>,
	now: Date,
	read: HistoryReader = sharedHistory
): Promise<WayTable> {
	if (itemIds.length === 0) {
		return newWayTable();
	}
	const rows = await read(itemIds);
	// The rows may be a few minutes old: only the items asked for now count.
	const asked = new Set(itemIds.map(String));
	return waysOfHistory(
		rows.filter((row) => asked.has(String(row._id.itemId))),
		docs,
		now
	);
}
