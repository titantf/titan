// Shop catalog for the plugin (§7.3 server section `catalog`, `GET /catalog`).
// Replaces every legacy `SELECT … FROM store_items` of the in-game shop
// (rows 25, 63, 66–70): the plugin caches the pages and filters/sorts locally
// (sale, hot, newest, categories, search) with no SQL at all.
import {
	itemLevelRange,
	itemTypeExplanation,
} from "@hype/contracts/item-schema";
import { StoreItemModel } from "@hype/db";
import type {
	CatalogItem,
	CatalogPage,
	CatalogSection,
} from "@hype/game-contract";
import type { StoreItemLean } from "../../commerce/items";
import {
	cleanItemDescription,
	isShopItem,
	shopCatalogFilter,
} from "../../commerce/items";
import { itemRefFilter, itemRefOf } from "./items";

/** Long names are truncated so a page always fits the plugin's 16 KB buffer. */
const NAME_MAX = 96;
const TYPE_MAX = 48;
const FUNCTION_MAX = 48;
const SECTION_TTL_MS = 10_000;

type CatalogDoc = StoreItemLean & {
	createdAt?: Date;
	loadoutSlot?: number;
	sold?: number;
	updatedAt?: Date;
};

const PROJECTION = {
	createdAt: 1,
	function: 1,
	legacyId: 1,
	loadoutSlot: 1,
	maxLevel: 1,
	minLevel: 1,
	name: 1,
	parentId: 1,
	price: 1,
	quality: 1,
	// isShopItem reads it: a retired item is `gone` for the plugins.
	retiredAt: 1,
	sale: 1,
	sold: 1,
	type: 1,
	updatedAt: 1,
} as const;

const unix = (d: Date | undefined) => (d ? Math.floor(d.getTime() / 1000) : 0);

/** Base item `_id` → its itemRef, for the rarity variants among `docs`. */
async function parentRefsOf(docs: CatalogDoc[]): Promise<Map<string, string>> {
	const ids = [
		...new Set(docs.filter((d) => d.parentId).map((d) => String(d.parentId))),
	];
	if (ids.length === 0) {
		return new Map();
	}
	const parents = await StoreItemModel.find(
		{ _id: { $in: ids } },
		{ _id: 1, legacyId: 1 }
	).lean();
	return new Map(parents.map((p) => [String(p._id), itemRefOf(p)]));
}

export function toCatalogItem(
	doc: CatalogDoc,
	parentRefs: Map<string, string> = new Map()
): CatalogItem {
	const item: CatalogItem = {
		at: unix(doc.createdAt),
		f: (doc.function ?? "").slice(0, FUNCTION_MAX),
		id: itemRefOf(doc),
		l: Math.trunc(doc.loadoutSlot ?? 0),
		n: doc.name.slice(0, NAME_MAX),
		p: Math.trunc(doc.price ?? 0),
		q: doc.quality ?? "Common",
		s: Math.min(1, Math.max(0, doc.sale ?? 0)),
		sold: Math.trunc(doc.sold ?? 0),
		t: (doc.type ?? "").slice(0, TYPE_MAX),
	};
	if (!isShopItem(doc)) {
		item.gone = true;
	}
	// Optional keys only when set: pages stay inside the plugin's buffer.
	const range = itemLevelRange(doc);
	if (range) {
		item.lmin = range.min;
		item.lmax = range.max;
	}
	const pid = doc.parentId ? parentRefs.get(String(doc.parentId)) : undefined;
	if (pid) {
		item.pid = pid;
	}
	return item;
}

let sectionCache: { at: number; value: CatalogSection } | null = null;

/** Catalog rev (unix seconds of the newest StoreItem change) and shop item count. */
export async function catalogSection(): Promise<CatalogSection> {
	if (sectionCache && Date.now() - sectionCache.at < SECTION_TTL_MS) {
		return sectionCache.value;
	}
	const [newest, count] = await Promise.all([
		StoreItemModel.findOne({}, { updatedAt: 1 })
			.sort({ updatedAt: -1 })
			.lean<{ updatedAt?: Date }>(),
		StoreItemModel.countDocuments(shopCatalogFilter),
	]);
	const value = { count, rev: unix(newest?.updatedAt) };
	sectionCache = { at: Date.now(), value };
	return value;
}

export function clearCatalogCache(): void {
	sectionCache = null;
}

/**
 * One page of the shop catalog. Without `since`: every shop item (sorted by
 * `_id` so pages are stable). With `since` (unix seconds): every item changed
 * at or after that second, including items no longer sold (`gone: true`), so
 * the plugin can patch its cache (re-sending an unchanged item is harmless).
 */
export async function catalogPage(query: {
	limit: number;
	page: number;
	since?: number;
}): Promise<CatalogPage> {
	const filter =
		query.since === undefined
			? shopCatalogFilter
			: { updatedAt: { $gte: new Date(query.since * 1000) } };
	const [total, docs, section] = await Promise.all([
		StoreItemModel.countDocuments(filter),
		StoreItemModel.find(filter, PROJECTION)
			.sort({ _id: 1 })
			.skip(query.page * query.limit)
			.limit(query.limit)
			.lean<CatalogDoc[]>(),
		catalogSection(),
	]);
	const parents = await parentRefsOf(docs);
	return {
		items: docs.map((d) => toCatalogItem(d, parents)),
		page: query.page,
		pages: Math.ceil(total / query.limit),
		rev: section.rev,
		total,
	};
}

/** One item with its description (inspect panel). Null when unknown. */
export async function catalogItemDetail(ref: string) {
	let filter: Record<string, unknown>;
	try {
		filter = itemRefFilter(ref);
	} catch {
		return null;
	}
	const doc = await StoreItemModel.findOne(filter, {
		...PROJECTION,
		description: 1,
	}).lean<CatalogDoc & { description?: string }>();
	if (!doc) {
		return null;
	}
	return {
		description: cleanItemDescription(doc.description).slice(0, 1024),
		item: toCatalogItem(doc, await parentRefsOf([doc])),
		typeExplanation: itemTypeExplanation(doc.type) ?? "",
	};
}
