// The sections of the collection book (load_collection.php): which item
// definitions each section holds. One list for the full book view
// (./collection-book.ts) and the light per-section counts the collector level
// needs (GET /api/social/profiles/:steamId/levels), so both count the same.
import type { CollectorSet } from "@hype/contracts/collector-levels";
import { NEVER_DROPPED_QUALITIES } from "@hype/contracts/items";
import { isPetType } from "@hype/contracts/pets";
import { SOUND_ITEM_TYPES } from "@hype/contracts/staff-item-kinds";
import { CollectionSlotModel, ITEM_QUALITIES, type mongoose } from "@hype/db";

import { staysWithOwner } from "../medals/locked";
import {
	type ItemDefView,
	inLegacySet,
	type StoreItemLike,
	SUPPLY_EXCLUSIVE_RANGE,
	toItemDefView,
} from "./catalog";
import { type CatalogItem, storeCatalog } from "./catalog-cache";
import {
	COLLECTION_CATEGORIES,
	COLLECTION_CATEGORY_EXCLUDE,
	COLLECTION_EVENTS,
	COLLECTION_HEADS,
} from "./collection-data";
import { ownedCounts } from "./owned-counts";
import { isManagedTitle } from "./staff-items/title-guard";

type Id = string | mongoose.Types.ObjectId;

/** One section of the book: its heading and which definitions it holds. */
export interface CollectionSectionDef {
	key: string;
	note?: string;
	/** Needs no slotting: an Auto slot leaves it out (#1821). */
	optional?: boolean;
	/** `item`: the stored definition, for what the public view leaves out. */
	pick: (d: ItemDefView, item: StoreItemLike) => boolean;
	subtitle?: string;
	title: string;
}

/** Retired, never priced and not from the old site: see `duplicateStaffItem`. */
const isDraft = (item: {
	legacyId?: unknown;
	price?: number | null;
	retiredAt?: Date | null;
}): boolean => Boolean(item.retiredAt) && !item.price && !item.legacyId;

/**
 * Whether the book can hold the definition. Never Dust, and never a title the
 * site hands out for a role, rank, level, region, race or season (#1427): it
 * is held for a time, so it can't complete a collection. Never a medal
 * (#1478), a bounty head (#52) or a look the player earned (#438): those stay
 * with their owner and count for nothing here. Never a pet (#1608): it is worn,
 * fed and grows, and no two are the same. Never the draft staff made of an item
 * (#5981): nobody can get it before it is put out.
 */
export const inCollectionBook = (item: {
	legacyId?: unknown;
	name?: string | null;
	price?: number | null;
	retiredAt?: Date | null;
	titleKey?: string | null;
	type?: string | null;
}): boolean =>
	item.name !== "Dust" &&
	!isDraft(item) &&
	!isManagedTitle(item) &&
	!staysWithOwner(item) &&
	!isPetType(item.type);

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
			(d.type === "Consumable" &&
				d.price === 0 &&
				!(NEVER_DROPPED_QUALITIES as readonly string[]).includes(d.quality)),
		subtitle: "Only in Supply Drops and Supply Crates",
		title: "Exclusive Items",
	},
	...COLLECTION_HEADS.map(({ key, starts, subtitle, title }) => ({
		key,
		pick: (_: ItemDefView, { weaponKey }: StoreItemLike) =>
			starts.some((start) => weaponKey?.startsWith(start)),
		subtitle,
		title,
	})),
	...COLLECTION_EVENTS.map((ev) => ({
		key: ev.key,
		note: ev.note,
		optional: ev.optional,
		pick: (d: ItemDefView) => inLegacySet(d.legacyId, ev.set),
		subtitle: ev.subtitle,
		title: ev.title,
	})),
];

/** What the book shows of a definition. */
export interface BookDef
	extends Pick<ItemDefView, "image" | "itemId" | "name" | "quality"> {
	/** Its type, for an item that plays a sound. */
	soundType?: string;
}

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
		.map((item) => ({ item, view: toItemDefView(item) }))
		.sort(
			({ view: a }, { view: b }) =>
				qualityRank(a.quality) - qualityRank(b.quality) ||
				a.name.localeCompare(b.name)
		);
	const members = COLLECTION_SECTIONS.map((s) =>
		defs
			.filter(({ item, view }) => s.pick(view, item))
			.map(({ view: { image, itemId, name, quality, type } }) => ({
				image,
				itemId,
				name,
				quality,
				...(SOUND_ITEM_TYPES.has(type) ? { soundType: type } : {}),
			}))
	);
	membership.set(catalog, members);
	return members;
}

const bookIds = new WeakMap<Map<string, CatalogItem>, Set<string>>();

/** Every item the book has a place for, in any section. */
export function bookItemIds(catalog: Map<string, CatalogItem>): Set<string> {
	const hit = bookIds.get(catalog);
	if (hit) {
		return hit;
	}
	const ids = new Set(
		sectionMembers(catalog).flatMap((defs) => defs.map((d) => d.itemId))
	);
	bookIds.set(catalog, ids);
	return ids;
}

/**
 * Owned and total per section, as the book view counts them (`count` and
 * `total` of each section of `collectionBook(userId, "book")`), without
 * building the book: one aggregate of the player's slotted items against the
 * in-process catalogue. `unique` is the `count` of that book: an item in two
 * sections is in both, and one item.
 */
export async function collectionSetCounts(
	userId: Id
): Promise<{ sets: CollectorSet[]; unique: number }> {
	const [catalog, slotted] = await Promise.all([
		storeCatalog(),
		ownedCounts(CollectionSlotModel, userId),
	]);
	const has = (itemId: string) => (slotted.get(itemId) ?? 0) > 0;
	return {
		sets: sectionMembers(catalog).map((defs) => ({
			owned: defs.filter((d) => has(d.itemId)).length,
			total: defs.length,
		})),
		unique: [...bookItemIds(catalog)].filter(has).length,
	};
}

/** The owner's book: what is in it and what it can hold (#1619). */
export async function ownBookOf(userId: mongoose.Types.ObjectId) {
	const [collected, catalog] = await Promise.all([
		ownedCounts(CollectionSlotModel, userId),
		storeCatalog(),
	]);
	return { collected, holds: bookItemIds(catalog) };
}
