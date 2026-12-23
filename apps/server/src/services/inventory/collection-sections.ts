// The sections of the collection book (load_collection.php): which item
// definitions each section holds. One list for the full book view
// (./collection-book.ts) and the light per-section counts the collector level
// needs (GET /api/social/profiles/:steamId/levels), so both count the same.
import { isBountyHeadType } from "@hype/contracts/bounty-head-item";
import type { CollectorSet } from "@hype/contracts/collector-levels";
import { isMedalItemType } from "@hype/contracts/medal-items";
import { CollectionSlotModel, ITEM_QUALITIES, type mongoose } from "@hype/db";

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
import { isManagedTitle } from "./staff-items/title-guard";

type Id = string | mongoose.Types.ObjectId;

/** One section of the book: its heading and which definitions it holds. */
export interface CollectionSectionDef {
	key: string;
	note?: string;
	pick: (d: ItemDefView) => boolean;
	subtitle?: string;
	title: string;
}

/**
 * Whether the book can hold the definition. Never Dust, and never a title the
 * site hands out for a role, rank, level, region, race or season (#1427): it
 * is held for a time, so it is no part of a permanent record. Never a medal
 * (#1478) or a bounty head (#52): both have their own shelf and count for
 * nothing here.
 */
export const inCollectionBook = (item: {
	name?: string | null;
	titleKey?: string | null;
	type?: string | null;
}): boolean =>
	item.name !== "Dust" &&
	!isManagedTitle(item) &&
	!isMedalItemType(item.type) &&
	!isBountyHeadType(item.type);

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

/** What the book shows of a definition. */
export type BookDef = Pick<
	ItemDefView,
	"image" | "itemId" | "name" | "quality"
>;

const qualityRank = (quality: string): number => {
	const i = (ITEM_QUALITIES as readonly string[]).indexOf(quality);
	return i === -1 ? ITEM_QUALITIES.length : i;
};

/**
 * The definitions of each section (by rarity, then by name) for one copy of
 * the catalogue. The catalogue copy is replaced on reload (catalog-cache.ts),
 * so a WeakMap keyed by it drops the old membership with the old copy.
 * Reading, sorting and sectioning the whole catalogue on every book view held
 * the API's one thread for about 90 ms each time (titan#1459).
 */
const membership = new WeakMap<Map<string, CatalogItem>, BookDef[][]>();

export function sectionMembers(catalog: Map<string, CatalogItem>): BookDef[][] {
	const hit = membership.get(catalog);
	if (hit) {
		return hit;
	}
	const defs = [...catalog.values()]
		.filter(inCollectionBook)
		.map(toItemDefView)
		.sort(
			(a, b) =>
				qualityRank(a.quality) - qualityRank(b.quality) ||
				a.name.localeCompare(b.name)
		);
	const members = COLLECTION_SECTIONS.map((s) =>
		defs
			.filter((d) => s.pick(d))
			.map(({ image, itemId, name, quality }) => ({
				image,
				itemId,
				name,
				quality,
			}))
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
	return sectionMembers(catalog).map((defs) => ({
		owned: defs.reduce(
			(n, d) => n + ((slotted.get(d.itemId) ?? 0) > 0 ? 1 : 0),
			0
		),
		total: defs.length,
	}));
}
