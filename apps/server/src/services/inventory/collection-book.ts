// load_collection.php / load_available_items_for_collection.php: the
// collection book (slotted items) and checklist (owned items) views.
import type { mongoose } from "@hype/db";
import {
	CollectionSlotModel,
	InventoryItemModel,
	ITEM_QUALITIES,
	StoreItemModel,
} from "@hype/db";
import type { ItemDefView, StoreItemLike } from "./catalog";
import { inLegacySet, SUPPLY_EXCLUSIVE_RANGE, toItemDefView } from "./catalog";
import {
	COLLECTION_CATEGORIES,
	COLLECTION_CATEGORY_EXCLUDE,
	COLLECTION_EVENTS,
} from "./collection-data";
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
 * flags missing items the owner has in their inventory.
 */
export async function collectionBook(
	userId: Id,
	view: "book" | "checklist",
	isOwner: boolean
) {
	const items = (await StoreItemModel.find(
		{ name: { $ne: "Dust" } },
		{
			image: 1,
			legacyId: 1,
			name: 1,
			price: 1,
			quality: 1,
			type: 1,
		}
	).lean()) as (StoreItemLike & { _id: ObjectId })[];
	const rank = (q: string) => {
		const i = (ITEM_QUALITIES as readonly string[]).indexOf(q);
		return i === -1 ? ITEM_QUALITIES.length : i;
	};
	const views = items
		.map((i) => ({ def: toItemDefView(i), raw: i }))
		.sort(
			(a, b) =>
				rank(a.def.quality) - rank(b.def.quality) ||
				a.def.name.localeCompare(b.def.name)
		);
	const [owned, available] = await Promise.all([
		ownedCounts(
			view === "book" ? CollectionSlotModel : InventoryItemModel,
			userId
		),
		isOwner && view === "book"
			? ownedCounts(InventoryItemModel, userId)
			: Promise.resolve(new Map<string, number>()),
	]);
	const toView = (d: ItemDefView): CollectionItemView => {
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
	const section = (
		key: string,
		title: string,
		pick: (d: ItemDefView) => boolean,
		extra: Partial<CollectionSection> = {}
	): CollectionSection => {
		const list = views.filter((v) => pick(v.def)).map((v) => toView(v.def));
		return {
			count: list.filter((i) => i.owned).length,
			items: list,
			key,
			title,
			total: list.length,
			...extra,
		};
	};
	const [exLo, exHi] = COLLECTION_CATEGORY_EXCLUDE;
	const [suLo, suHi] = SUPPLY_EXCLUSIVE_RANGE;
	const sections: CollectionSection[] = [
		...COLLECTION_CATEGORIES.map(([type, title]) =>
			section(
				`type-${type.toLowerCase().replaceAll(" ", "-")}`,
				title,
				(d) =>
					d.type === type &&
					d.price > 0 &&
					!(d.legacyId !== null && d.legacyId >= exLo && d.legacyId <= exHi)
			)
		),
		section(
			"supply",
			"Exclusive Items",
			(d) =>
				(d.legacyId !== null && d.legacyId >= suLo && d.legacyId <= suHi) ||
				(d.type === "Consumable" && d.price === 0 && d.quality !== "Titanium"),
			{ subtitle: "Only in Supply Drops and Supply Crates" }
		),
		...COLLECTION_EVENTS.map((ev) =>
			section(ev.key, ev.title, (d) => inLegacySet(d.legacyId, ev.set), {
				note: ev.note,
				subtitle: ev.subtitle,
			})
		),
	];
	const count = sections.reduce((s, x) => s + x.count, 0);
	const total = sections.reduce((s, x) => s + x.total, 0);
	return {
		count,
		percent: total === 0 ? 100 : (count / total) * 100,
		sections,
		total,
	};
}

/** load_available_items_for_collection.php: the owner's copies of an item. */
export async function availableForCollection(userId: Id, itemId: Id) {
	const item = await StoreItemModel.findById(itemId).lean();
	if (!item) {
		return null;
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
