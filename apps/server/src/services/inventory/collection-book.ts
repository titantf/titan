// load_collection.php / load_available_items_for_collection.php: the
// collection book (slotted items) and checklist (owned items, in the backpack
// or in the book) views.
import type { ItemOwnership } from "@hype/contracts/inventory";
import type { ItemCopyView } from "@hype/contracts/item-copy";
import {
	CollectionSlotModel,
	InventoryItemModel,
	type mongoose,
	StoreItemModel,
} from "@hype/db";
import { KEPT_WEAPON_ITEM_TYPE } from "@hype/game-contract";

import { type StoreItemLike, toItemDefView } from "./catalog";
import { type CatalogItem, storeCatalog } from "./catalog-cache";
import {
	type BookDef,
	bookItemIds,
	COLLECTION_SECTIONS,
	inCollectionBook,
	sectionMembers,
} from "./collection-sections";
import { copyViews, heldCopies, withCopy } from "./item-copies";
import { copiesNow, ownershipCounts } from "./ownership-counts";

type ObjectId = mongoose.Types.ObjectId;
type Id = string | ObjectId;

export interface CollectionItemView {
	available: boolean;
	/** What the slotted copy has (#1821). */
	copy?: ItemCopyView;
	image: string;
	itemId: string;
	name: string;
	owned: boolean;
	/** Left out when it was never theirs and when the counts are private. */
	ownership?: ItemOwnership;
	quality: string;
	/** The entry to take that copy out of: the owner's own view only. */
	slotId?: string;
	/** The type of an item that plays a sound. */
	soundType?: string;
}

export interface CollectionSection {
	count: number;
	items: CollectionItemView[];
	key: string;
	note?: string;
	optional?: boolean;
	subtitle?: string;
	title: string;
	total: number;
}

interface BookOptions {
	/**
	 * Off: no `ownership`, and `weapons` has only those they have now. The rest
	 * is the same, without the read of the player's whole item history (#4195).
	 */
	counts?: boolean;
	/** Who looks, when it is not the owner. */
	viewerId?: Id | null;
}

/** The weapons kept from MvM the player has or had (#1666), by name. */
const keptWeapons = (
	catalog: Map<string, CatalogItem>,
	itemIds: string[]
): BookDef[] =>
	itemIds
		.map((id) => catalog.get(id))
		.filter((item) => item?.type === KEPT_WEAPON_ITEM_TYPE)
		.map((item) => toItemDefView(item as CatalogItem))
		.sort((a, b) => a.name.localeCompare(b.name));

interface BookEntry {
	copy?: ItemCopyView;
	slotId: string;
}

/** The entries of the book by item, each with what its copy has (#1821). */
async function bookEntries(
	userId: Id,
	viewerId: Id | null,
	withCopies: boolean
): Promise<Map<string, BookEntry>> {
	const slots = await CollectionSlotModel.find(
		{ userId },
		{ heldItemId: 1, itemId: 1 }
	).lean();
	const held = slots.flatMap(({ heldItemId }) =>
		heldItemId ? [heldItemId] : []
	);
	const copies = await heldCopies(withCopies ? held : [], viewerId);
	return new Map(
		slots.map((slot) => [
			String(slot.itemId),
			{ copy: copies.get(String(slot.heldItemId)), slotId: String(slot._id) },
		])
	);
}

/**
 * load_collection.php. `view` = "book" counts slotted items (collection),
 * "checklist" counts owned items: those in the inventory, and those in the
 * book, where a slotted copy is out of the inventory but still theirs (#1821).
 * `available` (owner only) flags missing items the owner has in their
 * inventory. The definitions come from the in-process catalogue, sectioned once
 * per copy of it. Each item the player has or had says how many (#1666); kept
 * weapons are a list of their own that counts for nothing in the percentage.
 * `count` and `total` are different items: one in two sections counts once.
 */
export async function collectionBook(
	userId: Id,
	view: "book" | "checklist",
	isOwner: boolean,
	{ counts = true, viewerId = null }: BookOptions = {}
) {
	const viewer = isOwner ? userId : viewerId;
	const [catalog, slotted, ownership, present] = await Promise.all([
		storeCatalog(),
		// Only the book shows what the slotted copies have.
		bookEntries(userId, viewer, view === "book"),
		counts
			? ownershipCounts(userId, { viewerId: viewer })
			: new Map<string, ItemOwnership>(),
		counts ? new Map<string, number>() : copiesNow(userId, viewer),
	]);
	const hasNow = (itemId: string) =>
		(ownership.get(itemId)?.now ?? present.get(itemId) ?? 0) > 0;
	const toView = (d: BookDef): CollectionItemView => {
		const entry = slotted.get(d.itemId);
		const isOwned =
			Boolean(entry) || (view === "checklist" && hasNow(d.itemId));
		const had = ownership.get(d.itemId);
		return {
			available: isOwner && view === "book" && !isOwned && hasNow(d.itemId),
			...(entry?.copy ? { copy: entry.copy } : {}),
			image: d.image,
			itemId: d.itemId,
			name: d.name,
			owned: isOwned,
			...(had ? { ownership: had } : {}),
			quality: d.quality,
			...(isOwner && entry?.copy ? { slotId: entry.slotId } : {}),
			...(d.soundType ? { soundType: d.soundType } : {}),
		};
	};
	const members = sectionMembers(catalog);
	const sections: CollectionSection[] = COLLECTION_SECTIONS.map(
		({ pick: _pick, ...head }, i) => {
			const list = (members[i] ?? []).map(toView);
			return {
				...head,
				count: list.filter((item) => item.owned).length,
				items: list,
				total: list.length,
			};
		}
	);
	const count = new Set(
		sections.flatMap(({ items }) =>
			items.filter((item) => item.owned).map((item) => item.itemId)
		)
	).size;
	const total = bookItemIds(catalog).size;
	return {
		count,
		percent: total === 0 ? 100 : (count / total) * 100,
		sections,
		total,
		weapons: keptWeapons(catalog, [...ownership.keys(), ...present.keys()]).map(
			(d) => ({
				...toView(d),
				available: false,
				owned: hasNow(d.itemId),
			})
		),
	};
}

/**
 * load_available_items_for_collection.php: the owner's copies of an item, each
 * with what it has (#1621). None for a definition the book cannot hold.
 */
export async function availableForCollection(userId: Id, itemId: Id) {
	const item = await StoreItemModel.findById(itemId).lean();
	if (!item) {
		return null;
	}
	if (!inCollectionBook(item)) {
		return [];
	}
	const rows = await InventoryItemModel.find({ itemId, userId })
		.sort({ _id: 1 })
		.lean();
	const def = toItemDefView(item as StoreItemLike);
	// A present someone else wrapped stays closed here too (#1351).
	const open = rows.filter(
		(row) => !row.wrap || String(row.wrap.by) === String(userId)
	);
	const copies = await copyViews(open, userId);
	return open.map((row, i) => ({
		...withCopy(def, copies[i]),
		count: 1,
		favourite: row.favourite,
		id: String(row._id),
	}));
}
