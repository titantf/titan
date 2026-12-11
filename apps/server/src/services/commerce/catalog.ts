// Shop catalogue (load_shop_items.php / load_shop_item.php) and the gift shop
// listing (gifts.php). Read-only.
import { StoreItemModel } from "@hype/db";
import { pageResult } from "@hype/db/lib/pagination";
import { escapeRegex } from "@hype/db/lib/text";
import { cached } from "../stats/cache";
import { QUALITY_ORDER_DESC } from "./constants";
import type { StoreItemLean } from "./items";
import {
	expPackFilter,
	getStoreItem,
	giftCardFilter,
	isShopItem,
	plusGiftFilter,
	serializeItem,
	shopCatalogFilter,
} from "./items";
import { sortBy } from "./sort";
import type { FacetStage, PipelineStage } from "./types";

/** Catalogue pages without a search are shared for this long (as the HTTP `cacheFor`). */
export const CATALOG_CACHE_TTL_MS = 30_000;
export const CATALOG_CACHE_PREFIX = "shop:catalog:";

export const SHOP_ORDERS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

function sortStage(order: number): FacetStage[] {
	switch (order) {
		case 2:
			return [{ $sort: sortBy(["name", -1], ["_id", 1]) }];
		case 3:
			return [{ $sort: sortBy(["legacyId", -1], ["_id", -1]) }];
		case 4:
			return [{ $sort: sortBy(["legacyId", 1], ["_id", 1]) }];
		case 5:
			return [{ $sort: sortBy(["price", -1], ["_id", 1]) }];
		case 6:
			return [{ $sort: sortBy(["price", 1], ["_id", 1]) }];
		case 7:
		case 8:
			return [
				{
					$addFields: {
						_rank: { $indexOfArray: [QUALITY_ORDER_DESC, "$quality"] },
					},
				},
				{
					$sort: sortBy(
						["_rank", order === 7 ? 1 : -1],
						["name", 1],
						["_id", 1]
					),
				},
				{ $project: { _rank: 0 } },
			];
		default:
			return [{ $sort: sortBy(["name", 1], ["_id", 1]) }];
	}
}

export interface CatalogQuery {
	category: string;
	limit: number;
	order: number;
	page: number;
	search: string;
}

/**
 * load_shop_items.php: catalogue grid filtered by category + search, 8 sort
 * orders. Numbered pages: `{ items, page, limit, pages, total }`. Pages
 * without a search go through the shared TTL cache (bounded key space); a
 * free-text search always reads fresh.
 */
export function listCatalog(q: CatalogQuery) {
	const search = q.search.trim();
	if (search) {
		return loadCatalog(q, search);
	}
	return cached(
		`${CATALOG_CACHE_PREFIX}${q.category}:${q.order}:${q.page}:${q.limit}`,
		CATALOG_CACHE_TTL_MS,
		() => loadCatalog(q, "")
	);
}

async function loadCatalog(q: CatalogQuery, search: string) {
	const match: Record<string, unknown> = { ...shopCatalogFilter };
	if (q.category !== "Any") {
		match.type = q.category;
	}
	const pipeline: PipelineStage[] = [{ $match: match }];
	if (search) {
		pipeline.push({
			$match: {
				$expr: {
					$regexMatch: {
						input: { $concat: ["$quality", " ", "$name"] },
						options: "i",
						regex: escapeRegex(search),
					},
				},
			},
		});
	}
	const [result] = await StoreItemModel.aggregate<{
		items: StoreItemLean[];
		total: { n: number }[];
	}>([
		...pipeline,
		{
			$facet: {
				items: [
					...sortStage(q.order),
					{ $skip: (q.page - 1) * q.limit },
					{ $limit: q.limit },
				],
				total: [{ $count: "n" }],
			},
		},
	]);
	return pageResult(
		(result?.items ?? []).map(serializeItem),
		result?.total[0]?.n ?? 0,
		q
	);
}

/** load_shop_item.php: one item (inspect modal). */
export async function getItemDetail(ref: string) {
	const item = await getStoreItem(ref);
	return {
		...serializeItem(item),
		/** Buy-now / add-to-cart allowed (credits shop item). */
		purchasable: isShopItem(item),
		variants: await rarityVariants(item),
	};
}

/**
 * The rarity family of an item (TF2 style: one base item, one definition per
 * rarity, linked by `parentId`), lowest rarity first, when the shop sells
 * more than one of them. Empty for standalone items.
 */
async function rarityVariants(item: StoreItemLean) {
	const base = item.parentId ?? item._id;
	const family = await StoreItemModel.find(
		{ ...shopCatalogFilter, $or: [{ _id: base }, { parentId: base }] },
		{ _id: 1, image: 1, name: 1, price: 1, quality: 1, sale: 1 }
	)
		.limit(QUALITY_ORDER_DESC.length * 2)
		.lean<StoreItemLean[]>();
	if (family.length < 2) {
		return [];
	}
	const order: readonly string[] = QUALITY_ORDER_DESC;
	const rank = (q: string | null | undefined) => -order.indexOf(q ?? "");
	return family
		.sort((a, b) => rank(a.quality) - rank(b.quality))
		.map((v) => {
			const s = serializeItem(v);
			return {
				current: String(v._id) === String(item._id),
				id: s.id,
				image: s.image,
				name: s.name,
				quality: s.quality,
				salePrice: s.salePrice,
			};
		});
}

/** gifts.php: Titan+ gifts (gems), gift cards (credits), EXP packs (gems). */
export async function listGiftShop() {
	const [plus, giftcards, exppacks] = await Promise.all([
		StoreItemModel.find(plusGiftFilter)
			.sort(sortBy(["price", 1], ["_id", 1]))
			.lean<StoreItemLean[]>(),
		StoreItemModel.find(giftCardFilter)
			.sort(sortBy(["price", 1], ["_id", 1]))
			.lean<StoreItemLean[]>(),
		StoreItemModel.find(expPackFilter)
			.sort(sortBy(["price", 1], ["_id", 1]))
			.lean<StoreItemLean[]>(),
	]);
	return {
		exppacks: exppacks.map(serializeItem),
		giftcards: giftcards.map(serializeItem),
		plus: plus.map(serializeItem),
	};
}
