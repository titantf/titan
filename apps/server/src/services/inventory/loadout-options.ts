// What the loadout's pickers and the tool items offer
// (load_inventory_items_for_loadout.php): the player's own copies of one kind
// of item. Copies that differ (a level, an effect, a paint, wear) are a tile
// each, copies that are alike share one with their count (#1621). The level of
// a consumable does not count (#3235). Mini hats are a tile each: two alike can
// be worn on each other (#1998).
import { tileKey } from "@hype/contracts/copy-key";
import type { ItemCopyView } from "@hype/contracts/item-copy";
import { MEDAL_ITEM_TYPE } from "@hype/contracts/medal-items";
import { MINI_HAT_ITEM_TYPE } from "@hype/contracts/mini-hats";
import { PET_ITEM_TYPE } from "@hype/contracts/pets";
import { TITLE_ITEM_TYPE } from "@hype/contracts/player-titles";
import {
	BADGE_SLOT_ID,
	WORN_MEDAL_FUNCTION,
} from "@hype/contracts/worn-medals";
import { InventoryItemModel, type mongoose, StoreItemModel } from "@hype/db";

import {
	escapeRegex,
	type ItemDefView,
	LOADOUT_SLOT_BY_ID,
	type StoreItemLike,
	toItemDefView,
} from "./catalog";
import {
	COPY_FIELDS,
	copyViews,
	type StoredCopy,
	withCopy,
} from "./item-copies";
import { oid, RARITY_HIGH_FIRST } from "./queries";
import { NOT_WRAPPED } from "./wrapped";

type ObjectId = mongoose.Types.ObjectId;

interface OwnRow extends StoredCopy {
	_id: ObjectId;
	favourite?: boolean;
}

export interface LoadoutOption extends ItemDefView, ItemCopyView {
	/** When the copy came in, ISO: the newest of those that are alike. */
	addedAt: string;
	count: number;
	favourite: boolean;
	/** The copy that is equipped: the oldest of those that are alike. */
	id: string;
}

const addedAt = (row: OwnRow): string => row._id.getTimestamp().toISOString();

/**
 * A stack stands for several copies: no serial and no giver of one of them, and
 * no level when theirs differ.
 */
const stacked = (
	tile: LoadoutOption,
	row: OwnRow,
	{ level = null }: ItemCopyView
): LoadoutOption => ({
	...tile,
	addedAt: addedAt(row),
	count: tile.count + 1,
	favourite: tile.favourite || Boolean(row.favourite),
	gift: null,
	level: (tile.level ?? null) === level ? level : null,
	serial: null,
});

const rarityOf = (item: { quality: string }): number => {
	const rank = RARITY_HIGH_FIRST.indexOf(item.quality as never);
	return rank === -1 ? RARITY_HIGH_FIRST.length : rank;
};

/**
 * Unusual copies first (#1724), then the rarest, favourites, by name, the
 * highest level first.
 */
const byWorth = (a: LoadoutOption, b: LoadoutOption): number =>
	Number(Boolean(b.unusual)) - Number(Boolean(a.unusual)) ||
	rarityOf(a) - rarityOf(b) ||
	Number(b.favourite) - Number(a.favourite) ||
	a.name.localeCompare(b.name) ||
	(b.level ?? 0) - (a.level ?? 0);

/** The item types the slots of `category` take, as `itemFitsSlot` has it. */
const typesOf = (category: string) => {
	// The title slot takes "Player Title" only, nothing that merely contains
	// the words; the pet slot no food and no eggs (#1608).
	if (category === TITLE_ITEM_TYPE || category === PET_ITEM_TYPE) {
		return category;
	}
	const type = escapeRegex(category);
	// Every medal fits the Badge slot too (#769).
	return category === LOADOUT_SLOT_BY_ID.get(BADGE_SLOT_ID)?.category
		? { $regex: `${type}|^${MEDAL_ITEM_TYPE}$` }
		: { $regex: type };
};

/** The player's unwrapped copies of the items of `category`, as tiles. */
export async function loadoutOptions(
	userId: string | ObjectId,
	category: string
): Promise<LoadoutOption[]> {
	const owner = { userId: oid(userId) };
	const defs = await StoreItemModel.find({
		// Presents too: without wrap an index answers this, with it MongoDB read
		// every copy of the backpack. The copies below are the unwrapped ones.
		_id: { $in: await InventoryItemModel.distinct("itemId", owner) },
		// Only the level medals are worn on the character (#204).
		...(category === MEDAL_ITEM_TYPE
			? { function: { $regex: WORN_MEDAL_FUNCTION.source } }
			: {}),
		type: typesOf(category),
	}).lean();
	const itemOf = new Map(
		defs.map((d) => [String(d._id), toItemDefView(d as StoreItemLike)])
	);
	const rows = await InventoryItemModel.find(
		{ ...owner, ...NOT_WRAPPED, itemId: { $in: defs.map((d) => d._id) } },
		{ ...COPY_FIELDS, favourite: 1 }
	)
		.sort({ _id: 1 })
		.lean<OwnRow[]>();
	const views = await copyViews(rows, userId);
	const tiles = new Map<string, LoadoutOption>();
	for (const [i, row] of rows.entries()) {
		const item = itemOf.get(String(row.itemId));
		if (!item) {
			continue;
		}
		const view = views[i] ?? {};
		const key =
			category === MINI_HAT_ITEM_TYPE
				? String(row._id)
				: `${item.itemId} ${tileKey({ ...view, type: item.type })}`;
		const tile = tiles.get(key);
		if (tile) {
			tiles.set(key, stacked(tile, row, view));
		} else {
			tiles.set(key, {
				...withCopy(item, view),
				addedAt: addedAt(row),
				count: 1,
				favourite: Boolean(row.favourite),
				id: String(row._id),
				// The range is what a new copy may get, never what this one has.
				levelRange: null,
			});
		}
	}
	return [...tiles.values()].sort(byWorth);
}
