// What a chest can give, for the in-game inspect menu (#125). The pools are
// the ones the website shows and `openChest` draws from
// (services/inventory/chest-contents.ts); this only turns them into pages of
// short rows with each item's own chance.
import { StoreItemModel } from "@hype/db";
import type { ChestContentsPage } from "@hype/game-contract";

import { chestContents } from "../../inventory/chest-contents";
import { InventoryError } from "../../inventory/errors";
import { itemRefFilter } from "./items";

/** Long names are truncated so a page always fits the plugin's 16 KB buffer. */
const NAME_MAX = 96;

/** The website's format: two significant digits ("32%", "0.012%"). */
const CHANCE = new Intl.NumberFormat("en", { maximumSignificantDigits: 2 });

/** One page of the items the chest `ref` can give: its own rarity first, then the upgrade. */
export async function chestContentsPage(
	ref: string,
	query: { limit: number; page: number }
): Promise<ChestContentsPage> {
	const chest = await StoreItemModel.findOne(itemRefFilter(ref), {
		_id: 1,
	}).lean<{ _id: unknown }>();
	if (!chest) {
		throw new InventoryError(
			404,
			"ITEM_NOT_FOUND",
			"This item does not exist."
		);
	}
	const { pools, unusual } = await chestContents(String(chest._id));
	const rows = pools.flatMap((pool) =>
		pool.items.map((item) => ({
			c: `${CHANCE.format(pool.chancePct / pool.total)}%`,
			n: item.name.slice(0, NAME_MAX),
			q: item.quality,
		}))
	);
	const start = query.page * query.limit;
	return {
		items: rows.slice(start, start + query.limit),
		listed: rows.length,
		page: query.page,
		pages: Math.ceil(rows.length / query.limit),
		total: pools.reduce((sum, pool) => sum + pool.total, 0),
		...(unusual ? { unusual: `${CHANCE.format(unusual.chancePct)}%` } : {}),
	};
}
