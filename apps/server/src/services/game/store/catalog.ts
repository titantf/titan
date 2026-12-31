// Shop catalog for the plugin (§7.3 server section `catalog`, `GET /catalog`).
// Replaces every legacy `SELECT … FROM store_items` of the in-game shop
// (rows 25, 63, 66–70): the plugin caches the pages and filters/sorts locally
// (sale, hot, newest, categories, search) with no SQL at all.
import {
	CONSUMABLE_KIND_TYPES,
	shopCategoryOf,
} from "@hype/contracts/consumable-kinds";
import { itemLevelRange } from "@hype/contracts/item-schema";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { SHOWN_SHOP_CATEGORY_GROUPS } from "@hype/contracts/shop-categories";
import { StoreItemModel } from "@hype/db";
import type {
	CatalogCategory,
	CatalogItem,
	CatalogPage,
	CatalogSection,
} from "@hype/game-contract";

import {
	cleanItemDescription,
	cleanItemName,
	otherCurrencyOf,
	type StoreItemLean,
	saleRulesOf,
} from "../../commerce/items";
import { RANDOM_ITEM_FUNCTION } from "../../commerce/random-items";
import { inShopFilter, isInShopNow } from "../../commerce/sale-window";
import { itemExplanation } from "../../inventory/item-mode-lines";
import { itemRefFilter, itemRefOf } from "./items";

/**
 * Long names are truncated so a page always fits the plugin's 16 KB buffer.
 * They go without colour codes, which the shop never shows: with a code before
 * each letter, "Black Knight" was cut in its last one and no search found it
 * (#1744).
 */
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
	currency: 1,
	currencyPrice: 1,
	function: 1,
	legacyId: 1,
	loadoutSlot: 1,
	maxLevel: 1,
	minLevel: 1,
	name: 1,
	parentId: 1,
	price: 1,
	quality: 1,
	// isInShopNow reads it: a retired item is `gone` for the plugins.
	retiredAt: 1,
	sale: 1,
	saleEndsAt: 1,
	saleStartsAt: 1,
	sold: 1,
	type: 1,
	updatedAt: 1,
} as const;

const unix = (d: Date | undefined) => (d ? Math.floor(d.getTime() / 1000) : 0);

/** The website shop's categories by group (#1972); `n` only for a renamed type (#846). */
const SHOP_CATEGORY_LIST: CatalogCategory[] =
	SHOWN_SHOP_CATEGORY_GROUPS.flatMap(({ categories, label: g }) =>
		categories.map((t) => {
			const n = itemTypeName(t);
			return n === t ? { g, t } : { g, n, t };
		})
	);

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
	const cur = otherCurrencyOf(doc);
	const item: CatalogItem = {
		at: unix(doc.createdAt),
		...(cur ? { cur } : {}),
		f: (doc.function ?? "").slice(0, FUNCTION_MAX),
		id: itemRefOf(doc),
		l: Math.trunc(doc.loadoutSlot ?? 0),
		n: cleanItemName(doc.name).slice(0, NAME_MAX),
		p: Math.trunc((cur ? doc.currencyPrice : doc.price) ?? 0),
		q: doc.quality ?? "Common",
		s: cur ? 0 : Math.min(1, Math.max(0, doc.sale ?? 0)),
		sold: Math.trunc(doc.sold ?? 0),
		// The plugin lists an item under the category of this name (#1829).
		t: shopCategoryOf(doc.type).slice(0, TYPE_MAX),
	};
	if (!isInShopNow(doc)) {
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

/**
 * For a plugin that does not know prices in gems (#233), which it would show as
 * credits: not sold, and without a price.
 */
const withoutGems = ({ cur, ...item }: CatalogItem): CatalogItem =>
	cur ? { ...item, gone: true, p: 0 } : item;

let sectionCache: { at: number; value: CatalogSection } | null = null;

const WINDOW_FIELDS = ["saleEndsAt", "saleStartsAt"] as const;

/**
 * The last moment up to `now` at which a sale started or ended (#312), in unix
 * seconds. Nobody writes the item then, so its `updatedAt` does not say it.
 */
async function lastWindowChange(now: number): Promise<number> {
	const newest = await Promise.all(
		WINDOW_FIELDS.map(async (field) => {
			const doc = await StoreItemModel.findOne(
				{ [field]: { $gt: 0, $lte: now } },
				{ [field]: 1 }
			)
				.sort({ [field]: -1 })
				.lean<Pick<StoreItemLean, (typeof WINDOW_FIELDS)[number]>>();
			return doc?.[field] ?? 0;
		})
	);
	return Math.floor(Math.max(...newest) / 1000);
}

/**
 * Catalog rev (unix seconds of the newest StoreItem change, or of the last sale
 * that started or ended) and shop item count.
 */
export async function catalogSection(): Promise<CatalogSection> {
	if (sectionCache && Date.now() - sectionCache.at < SECTION_TTL_MS) {
		return sectionCache.value;
	}
	const now = Date.now();
	const [newest, windowChange, count] = await Promise.all([
		StoreItemModel.findOne({}, { updatedAt: 1 })
			.sort({ updatedAt: -1 })
			.lean<{ updatedAt?: Date }>(),
		lastWindowChange(now),
		StoreItemModel.countDocuments(inShopFilter(now)),
	]);
	const value = { count, rev: Math.max(unix(newest?.updatedAt), windowChange) };
	sectionCache = { at: Date.now(), value };
	return value;
}

export function clearCatalogCache(): void {
	sectionCache = null;
}

/** The items whose sale started or ended between the two moments (epoch ms). */
const windowChangedFilter = (since: number, now: number) =>
	WINDOW_FIELDS.map((field) => ({
		[field]: { $gt: 0, $gte: since, $lte: now },
	}));

/**
 * One page of the shop catalog. Without `since`: every shop item (sorted by
 * `_id` so pages are stable). With `since` (unix seconds): every item changed
 * at or after that second, including items no longer sold (`gone: true`), so
 * the plugin can patch its cache (re-sending an unchanged item is harmless).
 * The items no shop sells any more (#1770) go with every delta: they did not
 * change themselves, and a server that is up still has them on its shelf. So do
 * tools and Paint Cans, which moved to Consumable (#1829), and the items whose
 * sale started or ended since then (#312).
 * Without `gems` an item priced in gems is not in the shop (#233).
 */
export async function catalogPage(query: {
	gems?: "1";
	limit: number;
	page: number;
	since?: number;
}): Promise<CatalogPage> {
	const now = Date.now();
	const filter =
		query.since === undefined
			? { ...inShopFilter(now), ...(query.gems ? {} : { price: { $gt: 0 } }) }
			: {
					$or: [
						{ updatedAt: { $gte: new Date(query.since * 1000) } },
						...windowChangedFilter(query.since * 1000, now),
						{ function: RANDOM_ITEM_FUNCTION, price: { $gt: 0 } },
						{ price: { $gt: 0 }, type: { $in: [...CONSUMABLE_KIND_TYPES] } },
					],
				};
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
	const page: CatalogPage = {
		items: docs
			.map((d) => toCatalogItem(d, parents))
			.map((item) => (query.gems ? item : withoutGems(item))),
		page: query.page,
		pages: Math.ceil(total / query.limit),
		rev: section.rev,
		total,
	};
	if (query.page === 0) {
		// Browse Shop lists the website shop's categories (#1322).
		page.categories = SHOP_CATEGORY_LIST;
	}
	return page;
}

/**
 * Who can buy an item on sale and how many are left (#5273), as the badges of
 * the website say it (components/commerce/sale-rules.tsx).
 */
function saleRuleText(doc: CatalogDoc): string {
	const rules = isInShopNow(doc) ? saleRulesOf(doc) : null;
	if (!rules) {
		return "";
	}
	const { left, limit, plusOnly } = rules;
	return [
		plusOnly ? "Only Titan+ players can buy this." : "",
		left === 0 ? "Sold out." : "",
		left ? `Limited: ${left} of ${limit} left.` : "",
	]
		.filter(Boolean)
		.join(" ");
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
		limitSold: 1,
		plusOnly: 1,
		shopLimit: 1,
	}).lean<CatalogDoc & { description?: string }>();
	if (!doc) {
		return null;
	}
	return {
		description: [saleRuleText(doc), cleanItemDescription(doc.description)]
			.filter(Boolean)
			.join("\n")
			.slice(0, 1024),
		item: toCatalogItem(doc, await parentRefsOf([doc])),
		typeExplanation: itemExplanation(doc) ?? "",
	};
}
