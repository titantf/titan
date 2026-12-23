// load_collection.php / load_available_items_for_collection.php: the
// collection book (slotted items) and checklist (owned items) views.
import {
	CollectionSlotModel,
	InventoryItemModel,
	type mongoose,
	StoreItemModel,
} from "@hype/db";

import { type StoreItemLike, toItemDefView } from "./catalog";
import { storeCatalog } from "./catalog-cache";
import {
	type BookDef,
	COLLECTION_SECTIONS,
	inCollectionBook,
	sectionMembers,
} from "./collection-sections";
import { ownedCounts } from "./queries";

type ObjectId = mongoose.Types.ObjectId;
type Id = string | ObjectId;

export interface CollectionItemView {
	available: boolean;
	image: string;
	itemId: string;
	name: string;
	owned: boolean;
	quality: string;
}

export interface CollectionSection {
	count: number;
	items: CollectionItemView[];
	key: string;
	note?: string;
	subtitle?: string;
	title: string;
	total: number;
}

/**
 * load_collection.php. `view` = "book" counts slotted items (collection),
 * "checklist" counts owned items (store_inventory). `available` (owner only)
 * flags missing items the owner has in their inventory. The definitions come
 * from the in-process catalogue, sectioned once per copy of it.
 */
export async function collectionBook(
	userId: Id,
	view: "book" | "checklist",
	isOwner: boolean
) {
	const [catalog, owned, available] = await Promise.all([
		storeCatalog(),
		ownedCounts(
			view === "book" ? CollectionSlotModel : InventoryItemModel,
			userId
		),
		isOwner && view === "book"
			? ownedCounts(InventoryItemModel, userId)
			: Promise.resolve(new Map<string, number>()),
	]);
	const toView = (d: BookDef): CollectionItemView => {
		const isOwned = (owned.get(d.itemId) ?? 0) > 0;
		return {
			available: !isOwned && (available.get(d.itemId) ?? 0) > 0,
			image: d.image,
			itemId: d.itemId,
			name: d.name,
			owned: isOwned,
			quality: d.quality,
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
	const count = sections.reduce((s, x) => s + x.count, 0);
	const total = sections.reduce((s, x) => s + x.total, 0);
	return {
		count,
		percent: total === 0 ? 100 : (count / total) * 100,
		sections,
		total,
	};
}

/**
 * load_available_items_for_collection.php: the owner's copies of an item.
 * None for a definition the book cannot hold.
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
	return rows.map((row) => ({
		...def,
		count: 1,
		favourite: row.favourite,
		id: String(row._id),
	}));
}
