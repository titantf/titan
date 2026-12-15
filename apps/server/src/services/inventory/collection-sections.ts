// The sections of the collection book (load_collection.php): which item
// definitions each section holds. One list for the full book view
// (./collection-book.ts) and the light per-section counts the collector level
// needs (GET /api/social/profiles/:steamId/levels), so both count the same.
import type { CollectorSet } from "@hype/contracts/collector-levels";
import { CollectionSlotModel, type mongoose } from "@hype/db";

import {
	type ItemDefView,
	inLegacySet,
	SUPPLY_EXCLUSIVE_RANGE,
	toItemDefView,
} from "./catalog";
import { type CatalogItem, storeCatalog } from "./catalog-cache";
import {
	COLLECTION_CATEGORIES,
	COLLECTION_CATEGORY_EXCLUDE,
	COLLECTION_EVENTS,
} from "./collection-data";
import { ownedCounts } from "./queries";

type Id = string | mongoose.Types.ObjectId;

/** One section of the book: its heading and which definitions it holds. */
export interface CollectionSectionDef {
	key: string;
	note?: string;
	pick: (d: ItemDefView) => boolean;
	subtitle?: string;
	title: string;
}

/** Definitions the book never shows. */
const inCollectionBook = (item: { name?: string | null }): boolean =>
	item.name !== "Dust";

const [exLo, exHi] = COLLECTION_CATEGORY_EXCLUDE;
const [suLo, suHi] = SUPPLY_EXCLUSIVE_RANGE;

/** The book's sections, in display order. */
export const COLLECTION_SECTIONS: readonly CollectionSectionDef[] = [
	...COLLECTION_CATEGORIES.map(([type, title]) => ({
		key: `type-${type.toLowerCase().replaceAll(" ", "-")}`,
		pick: (d: ItemDefView) =>
			d.type === type &&
			d.price > 0 &&
			!(d.legacyId !== null && d.legacyId >= exLo && d.legacyId <= exHi),
		title,
	})),
	{
		key: "supply",
		pick: (d) =>
			(d.legacyId !== null && d.legacyId >= suLo && d.legacyId <= suHi) ||
			(d.type === "Consumable" && d.price === 0 && d.quality !== "Titanium"),
		subtitle: "Only in Supply Drops and Supply Crates",
		title: "Exclusive Items",
	},
	...COLLECTION_EVENTS.map((ev) => ({
		key: ev.key,
		note: ev.note,
		pick: (d: ItemDefView) => inLegacySet(d.legacyId, ev.set),
		subtitle: ev.subtitle,
		title: ev.title,
	})),
];

/**
 * Item ids per section for one copy of the catalogue. The catalogue copy is
 * replaced on reload (catalog-cache.ts), so a WeakMap keyed by it drops the
 * old membership with the old copy.
 */
const membership = new WeakMap<Map<string, CatalogItem>, string[][]>();

function sectionMembers(catalog: Map<string, CatalogItem>): string[][] {
	const hit = membership.get(catalog);
	if (hit) {
		return hit;
	}
	const defs = [...catalog.values()]
		.filter(inCollectionBook)
		.map(toItemDefView);
	const members = COLLECTION_SECTIONS.map((s) =>
		defs.filter((d) => s.pick(d)).map((d) => d.itemId)
	);
	membership.set(catalog, members);
	return members;
}

/**
 * Owned and total per section, as the book view counts them (`count` and
 * `total` of each section of `collectionBook(userId, "book")`), without
 * building the book: one aggregate of the player's slotted items against the
 * in-process catalogue.
 */
export async function collectionSetCounts(userId: Id): Promise<CollectorSet[]> {
	const [catalog, slotted] = await Promise.all([
		storeCatalog(),
		ownedCounts(CollectionSlotModel, userId),
	]);
	return sectionMembers(catalog).map((ids) => ({
		owned: ids.reduce((n, id) => n + ((slotted.get(id) ?? 0) > 0 ? 1 : 0), 0),
		total: ids.length,
	}));
}
