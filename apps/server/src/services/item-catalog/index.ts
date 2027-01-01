// The public item catalog (#1078): every item definition (the one StoreItem
// table the shop, inventory and collection book read), searchable and
// filterable, and one item's page with how to get it, its market value and
// how many copies exist. Read-only.
import { catalogHref } from "@hype/contracts/item-catalog";
import type {
	CatalogBrief,
	CatalogDetail,
	CatalogItem,
	CatalogMine,
	CatalogPage,
	CatalogQuery,
	CatalogWay,
	HowToGet,
} from "@hype/contracts/item-catalog-schemas";
import type { ItemNumbers } from "@hype/contracts/item-sales";
import { PET_ITEM_TYPE } from "@hype/contracts/pets";
import { isShownItemType } from "@hype/contracts/shop-categories";
import { InventoryItemModel, mongoose, StoreItemModel } from "@hype/db";
import { pageResult } from "@hype/db/lib/pagination";

import {
	allItemSales,
	itemCirculation,
	itemNumbers,
	itemSales,
} from "../commerce/item-sales";
import { itemRefFilter } from "../commerce/items";
import { legacyIdFilter } from "../inventory/catalog";
import { storeCatalog } from "../inventory/catalog-cache";
import { chestDropFilter } from "../inventory/chests";
import { bookItemIds } from "../inventory/collection-sections";
import { ownCopy } from "../inventory/own-copy";
import { ownedCounts } from "../inventory/owned-counts";
import { listedByItem } from "../inventory/staff-items/facts";
import { sellableCopyId } from "../market/sellable-copy";
import type { TradableDef } from "../market/tradable";
import { BRIEF_STALE_MS, cached } from "../stats/cache";
import { readHistory } from "./history-ways";
import {
	type CatalogEntry,
	catalogEntry,
	catalogFacets,
	filterCatalog,
	isCatalogItem,
	shownInCatalog,
} from "./list";
import { loadItemSources } from "./sources";
import {
	CATALOG_FIELDS,
	type CatalogDoc,
	cardSeriesOf,
	toCatalogItem,
} from "./view";
import { howToGetOf, marketWay, tidyWays } from "./ways";

type ObjectId = mongoose.Types.ObjectId;

/**
 * How long one read of every definition is shared. A reload takes about 135 MB
 * for a moment (#5724), so not every minute: an item's own page reads its price,
 * its market listings and an item made since then by itself.
 */
export const CATALOG_SNAPSHOT_TTL_MS = 5 * 60_000;
/** How long the small reads of one item are shared (as the HTTP cache). */
const ITEM_TTL_MS = 60_000;
const SNAPSHOT_KEY = "items:catalog:snapshot";
const LISTED_KEY = "items:catalog:listed:";
const NEW_ITEM_KEY = "items:catalog:new:";
/** Related items a detail page shows at most (variants, set members). */
const RELATED_MAX = 24;

interface Snapshot {
	/** With the pets, for the item picker of the text boxes. */
	all: CatalogEntry[];
	/** Without the pets: the Petdex has every species once (#3608). */
	entries: CatalogEntry[];
	/** With the pets: the type "Pet" leads to the Petdex. */
	facets: ReturnType<typeof catalogFacets>;
	/** Every definition it read, by id: one made later is not in `ways` yet. */
	known: ReadonlySet<string>;
	/** Listed items no part of the site is known to give (the staff list). */
	noSource: string[];
	/** The ways to get every definition, by item id (./sources). */
	ways: ReadonlyMap<string, CatalogWay[]>;
}

/** The retired definitions somebody still holds a copy of. */
async function heldRetiredIds(
	docs: readonly CatalogDoc[]
): Promise<Set<string>> {
	const retired = docs.filter((doc) => doc.retiredAt).map((doc) => doc._id);
	if (retired.length === 0) {
		return new Set();
	}
	const ids = await InventoryItemModel.distinct("itemId", {
		itemId: { $in: retired },
	});
	return new Set(ids.map(String));
}

async function loadSnapshot(): Promise<Snapshot> {
	const [docs, sales] = await Promise.all([
		StoreItemModel.find({}, CATALOG_FIELDS).lean<CatalogDoc[]>(),
		allItemSales(),
	]);
	const [heldRetired, { planned, ways }] = await Promise.all([
		heldRetiredIds(docs),
		loadItemSources(docs, new Date()),
	]);
	const all: CatalogEntry[] = [];
	for (const doc of docs) {
		const shown =
			isCatalogItem(doc) &&
			isShownItemType(doc.type ?? "") &&
			shownInCatalog(String(doc._id), Boolean(doc.retiredAt), heldRetired);
		if (!shown) {
			continue;
		}
		const item = toCatalogItem(doc, ways.get(String(doc._id)) ?? []);
		if (item.name) {
			all.push(catalogEntry(item, doc.createdAt, sales.get(item.id)));
		}
	}
	const entries = all.filter(({ item }) => item.type !== PET_ITEM_TYPE);
	const noSource = entries
		.filter(({ item }) => item.status === "unknown" && !planned.has(item.id))
		.map(({ item }) => item.id);
	return {
		all,
		entries,
		facets: catalogFacets(all),
		known: new Set(docs.map((doc) => String(doc._id))),
		noSource,
		ways,
	};
}

// Every item popover reads it too: past its time the last snapshot still
// answers while the next one loads (#1459).
const snapshot = () =>
	cached(SNAPSHOT_KEY, CATALOG_SNAPSHOT_TTL_MS, loadSnapshot, BRIEF_STALE_MS);

/**
 * The ways of a definition made after the snapshot (#3722): a Chemistry Set,
 * the item it makes or a kept weapon is made when a player gets it. Read with
 * the item it was made of, which tells where a Titanium copy comes from.
 */
async function newItemWays(id: string): Promise<CatalogWay[]> {
	const doc = await StoreItemModel.findById(
		id,
		CATALOG_FIELDS
	).lean<CatalogDoc>();
	if (!doc) {
		return [];
	}
	const base = doc.parentId
		? await StoreItemModel.findById(
				doc.parentId,
				CATALOG_FIELDS
			).lean<CatalogDoc>()
		: null;
	const { ways } = await loadItemSources(
		base ? [doc, base] : [doc],
		new Date(),
		readHistory
	);
	return ways.get(id) ?? [];
}

/**
 * An item's ways with the Marketplace as it is right now. Null: the item is
 * newer than the snapshot and tells no way itself, so nobody can say yet that
 * it has none.
 */
async function liveWays(
	id: string,
	listed: { lowest: number | null; n: number } | undefined
): Promise<CatalogWay[] | null> {
	const { known, ways } = await snapshot();
	const isNew = !known.has(id);
	const found = isNew
		? await cached(`${NEW_ITEM_KEY}${id}`, ITEM_TTL_MS, () => newItemWays(id))
		: (ways.get(id) ?? []);
	const kept = found.filter((way) => way.source !== "market");
	const market = marketWay(id, listed);
	if (market) {
		return tidyWays([...kept, market]);
	}
	return isNew && kept.length === 0 ? null : kept;
}

/**
 * How to get an item, in one line (the item popover), or null when it is too
 * new to say.
 */
export async function catalogHowToGet(
	id: string,
	listed?: { lowest: number | null; n: number }
): Promise<HowToGet | null> {
	const ways = await liveWays(id, listed);
	return ways && howToGetOf(ways);
}

/** The catalog items without a known source: the staff list (#1622). */
export async function noSourceItemIds(): Promise<string[]> {
	const { noSource } = await snapshot();
	return noSource;
}

/** Every catalog item's name and page, for the site search (#819). */
export async function catalogNames(): Promise<
	(CatalogBrief & { href: string })[]
> {
	const { entries } = await snapshot();
	return entries.map(({ item }) => ({
		...brief(item),
		href: catalogHref(item),
	}));
}

/** Every catalog item, the pets too, to look one up by name (the Discord bot). */
export async function catalogBriefs(): Promise<CatalogBrief[]> {
	const { all } = await snapshot();
	return all.map(({ item }) => brief(item));
}

/** The catalog items among `ids`, the pets too (the wishlist, #4987). */
export async function catalogItemsOf(
	ids: ReadonlySet<string>
): Promise<Map<string, CatalogItem>> {
	const { all } = await snapshot();
	return new Map(
		all.flatMap(({ item }) =>
			ids.has(item.id) ? [[item.id, item] as const] : []
		)
	);
}

const NO_MARKET = { listed: 0, lowest: null };

/** One page of the catalog with the filters' values and market numbers. */
export async function listCatalogItems(
	query: CatalogQuery
): Promise<CatalogPage> {
	const { all, entries, facets } = await snapshot();
	const matched = filterCatalog(query.pets ? all : entries, query);
	const start = (query.page - 1) * query.limit;
	const shown = matched.slice(start, start + query.limit).map((e) => e.item);
	// An aggregation does not cast: the ids go in as ObjectIds.
	const market = await listedByItem(
		shown.map((item) => new mongoose.Types.ObjectId(item.id))
	);
	return {
		...pageResult(
			shown.map((item) => {
				const listed = market.get(item.id);
				return {
					...item,
					market: listed
						? { listed: listed.n, lowest: listed.lowest }
						: NO_MARKET,
				};
			}),
			matched.length,
			query
		),
		facets,
	};
}

const brief = (item: CatalogItem): CatalogBrief => ({
	id: item.id,
	image: item.image,
	name: item.name,
	quality: item.quality,
	slug: item.slug,
	type: item.type,
});

async function related(
	filter: Record<string, unknown>,
	self: ObjectId
): Promise<CatalogBrief[]> {
	const docs = await StoreItemModel.find(
		{ $and: [filter, { _id: { $ne: self } }] },
		CATALOG_FIELDS
	)
		.sort({ legacyId: 1, _id: 1 })
		.limit(RELATED_MAX)
		.lean<CatalogDoc[]>();
	return docs.filter(isCatalogItem).map((doc) => brief(toCatalogItem(doc, [])));
}

/**
 * One item's catalog page by its id or legacy number, or null. Throws the
 * commerce 404 for a ref that is neither.
 */
export async function catalogDetail(
	ref: string
): Promise<CatalogDetail | null> {
	const doc = await StoreItemModel.findOne(
		itemRefFilter(ref),
		CATALOG_FIELDS
	).lean<CatalogDoc>();
	if (!(doc && isCatalogItem(doc))) {
		return null;
	}
	const id = doc._id as unknown as ObjectId;
	const series = cardSeriesOf(doc.legacyId);
	const family = doc.parentId ?? doc._id;
	const [listed, circulation, sales] = await Promise.all([
		cached(`${LISTED_KEY}${String(doc._id)}`, ITEM_TTL_MS, async () =>
			(await listedByItem([id])).get(String(id))
		),
		// The count the item's card shows too: a page that asks for both counts
		// the copies once.
		itemCirculation(String(doc._id)),
		itemSales(String(doc._id)),
	]);
	const [variants, setItems, live, book] = await Promise.all([
		related({ $or: [{ _id: family }, { parentId: family }] }, id),
		series ? related(legacyIdFilter(series.set), id) : [],
		liveWays(String(doc._id), listed),
		storeCatalog([String(doc._id)]),
	]);
	const ways = live ?? [];
	return {
		chest: chestDropFilter(doc, false) !== null,
		circulation,
		inBook: bookItemIds(book).has(String(doc._id)),
		item: {
			...toCatalogItem(doc, ways),
			market: listed ? { listed: listed.n, lowest: listed.lowest } : NO_MARKET,
		},
		sales,
		setItems,
		variants,
		ways,
	};
}

/** What the item card says about an item's sales and copies, or null. */
export async function catalogNumbers(ref: string): Promise<ItemNumbers | null> {
	const doc = await StoreItemModel.findOne(itemRefFilter(ref), {
		name: 1,
		type: 1,
	}).lean<Pick<CatalogDoc, "_id" | "name" | "type">>();
	return doc && isCatalogItem(doc) ? itemNumbers(String(doc._id)) : null;
}

/**
 * Copies of an item in one player's backpack (the "You own it" line). With
 * `copyId`, `copy` is that one or nothing. A present someone else wrapped
 * (#1351) is not counted: the line would tell what is inside.
 */
export async function ownedCopies(
	ref: string,
	userId: ObjectId,
	copyId?: string
): Promise<CatalogMine | null> {
	const doc = await StoreItemModel.findOne(itemRefFilter(ref), {
		_id: 1,
		function: 1,
		isMarketable: 1,
		type: 1,
	}).lean<TradableDef & { _id: ObjectId }>();
	if (!doc) {
		return null;
	}
	const [owned, copy, sellableId] = await Promise.all([
		ownedCounts(InventoryItemModel, userId, [doc._id], {
			"wrap.by": { $in: [null, userId] },
		}),
		ownCopy(doc, userId, copyId),
		sellableCopyId(doc, userId),
	]);
	return { copies: owned.get(String(doc._id)) ?? 0, copy, sellableId };
}
