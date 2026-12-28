// What a chest can give, for the in-game inspect menu (#125). The pools are
// the ones the website shows and `openChest` draws from
// (services/inventory/chest-contents.ts); this only turns them into pages of
// short rows with each item's own chance.
import { cleanItemName, StoreItemModel } from "@hype/db";
import type { ChestContentsPage } from "@hype/game-contract";

import { chestContents } from "../../inventory/chest-contents";
import { chestEggDay } from "../../inventory/chest-eggs";
import { InventoryError } from "../../inventory/errors";
import { itemRefFilter } from "./items";

/** Long names are truncated, after their colour codes (#1744), so a page always fits the plugin's 16 KB buffer. */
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
	const {
		chest: view,
		eggs,
		paintedChancePct,
		pools,
		randomWeapon,
		unusual,
	} = await chestContents(String(chest._id));
	const items = pools.flatMap((pool) =>
		pool.items.map((item) => ({
			c: `${CHANCE.format(pool.chancePct / pool.total)}%`,
			n: cleanItemName(item.name).slice(0, NAME_MAX),
			q: item.quality,
		}))
	);
	// The weapons with random stats (#1838) are one row, first: its chance is
	// higher than any item's. Its real rarity comes with the roll.
	const weapon = randomWeapon && {
		c: `${CHANCE.format(randomWeapon.chancePct)}%`,
		n: "Weapon with random stats",
		q: view.quality,
	};
	// Then the Pet Eggs (#3609), which chests made before their day do not give.
	const eggRows = (eggs?.eggs ?? []).map(({ chancePct, item }) => ({
		c: `${CHANCE.format(chancePct)}%`,
		n: `${cleanItemName(item.name)} (chests since ${chestEggDay(true)})`,
		q: item.quality,
	}));
	const extra = weapon ? [weapon, ...eggRows] : eggRows;
	const rows = [...extra, ...items];
	const start = query.page * query.limit;
	return {
		items: rows.slice(start, start + query.limit),
		listed: rows.length,
		page: query.page,
		pages: Math.ceil(rows.length / query.limit),
		...(paintedChancePct
			? { painted: `${CHANCE.format(paintedChancePct)}%` }
			: {}),
		total: pools.reduce((sum, pool) => sum + pool.total, extra.length),
		...(unusual ? { unusual: `${CHANCE.format(unusual.chancePct)}%` } : {}),
	};
}
