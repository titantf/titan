// Shop catalogue (load_shop_items.php / load_shop_item.php) and the gift shop
// listing (gifts.php). Read-only.
import {
	CONSUMABLE_KIND_IDS,
	CONSUMABLE_TYPE,
	consumableKindOf,
	consumableTypes,
} from "@hype/contracts/consumable-kinds";
import { POSE_FILTERS, poseKindsOf } from "@hype/contracts/poses";
import {
	SITE_ITEM_KINDS,
	SITE_ITEM_TYPE,
	SITE_LOOK_TYPES,
	type SiteItemKind,
} from "@hype/contracts/site-items";
import { ItemSalesModel, itemSearchFilter, StoreItemModel } from "@hype/db";
import { pageResult } from "@hype/db/lib/pagination";
import { siteItemFunctionsOfKind } from "../inventory/site-items";
import { cached } from "../stats/cache";
import { QUALITY_ORDER_DESC } from "./constants";
import { itemNumbers, withSoldThisWeek } from "./item-sales";
import {
	expPackFilter,
	getStoreItem,
	giftCardFilter,
	plusGiftFilter,
	type StoreItemLean,
	serializeItem,
} from "./items";
import { inShopFilter, isInShopNow, onSaleFilter } from "./sale-window";
import { sortBy } from "./sort";
import type { FacetStage, PipelineStage } from "./types";

/** Catalogue pages without a search are shared for this long (as the HTTP `cacheFor`). */
export const CATALOG_CACHE_TTL_MS = 30_000;
export const CATALOG_CACHE_PREFIX = "shop:catalog:";

/** What a list can be narrowed to: a kind of Site Look, the poses or a group of
 * them (#1968), or a kind of Consumable. */
export const SHOP_KINDS = [
	...SITE_ITEM_KINDS,
	...POSE_FILTERS,
	...CONSUMABLE_KIND_IDS,
] as const;

export const SHOP_ORDERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

/**
 * Items in the order they joined the shop, newest first (or oldest first).
 * An item made on this site has no legacy id and is newer than all that do.
 */
export const newestFirst = (direction: 1 | -1 = -1): FacetStage[] => [
	{
		$addFields: {
			_age: { $ifNull: ["$legacyId", Number.MAX_SAFE_INTEGER] },
		},
	},
	{ $sort: sortBy(["_age", direction], ["_id", direction]) },
	{ $project: { _age: 0 } },
];

/** Most copies sold first, in the last 7 days or since the shop opened (#1631). */
const bestSelling = (period: "total" | "week"): FacetStage[] => [
	{
		$lookup: {
			as: "_sales",
			foreignField: "_id",
			from: ItemSalesModel.collection.collectionName,
			localField: "_id",
		},
	},
	{
		$addFields: {
			_total: { $sum: "$_sales.total" },
			_week: { $sum: "$_sales.week" },
		},
	},
	{
		$sort:
			period === "week"
				? sortBy(["_week", -1], ["_total", -1], ["name", 1], ["_id", 1])
				: sortBy(["_total", -1], ["_week", -1], ["name", 1], ["_id", 1]),
	},
	{ $project: { _sales: 0, _total: 0, _week: 0 } },
];

/**
 * By what a copy costs now: `_paid` is `priceOnSale` (@hype/contracts/sale-price)
 * in the database. Prices in gems (#233) cannot be compared: they come last.
 */
const byPrice = (direction: 1 | -1): FacetStage[] => [
	{
		$addFields: {
			_other: { $cond: [{ $gt: ["$price", 0] }, 0, 1] },
			_paid: {
				$cond: [
					{ $gt: ["$sale", 0] },
					{
						$floor: {
							$divide: [
								{
									$add: [
										{
											$multiply: [
												"$price",
												{
													$subtract: [
														10_000,
														{
															$floor: {
																$add: [{ $multiply: ["$sale", 10_000] }, 0.5],
															},
														},
													],
												},
											],
										},
										5000,
									],
								},
								10_000,
							],
						},
					},
					"$price",
				],
			},
		},
	},
	{
		$sort: sortBy(
			["_other", 1],
			["_paid", direction],
			["currency", 1],
			["currencyPrice", direction],
			["_id", 1]
		),
	},
	{ $project: { _other: 0, _paid: 0 } },
];

function sortStage(order: number): FacetStage[] {
	switch (order) {
		case 2:
			return [{ $sort: sortBy(["name", -1], ["_id", 1]) }];
		case 3:
			return newestFirst();
		case 4:
			return newestFirst(1);
		case 5:
			return byPrice(-1);
		case 6:
			return byPrice(1);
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
		case 9:
			return bestSelling("week");
		case 10:
			return bestSelling("total");
		default:
			return [{ $sort: sortBy(["name", 1], ["_id", 1]) }];
	}
}

export interface CatalogQuery {
	category: string;
	/** One kind of Site Look (hats, poses…) or Consumable (tools…). "Any" lists
	 * that kind too; every other category ignores it. */
	kind?: (typeof SHOP_KINDS)[number];
	limit: number;
	order: number;
	page: number;
	search: string;
}

/**
 * load_shop_items.php: catalogue grid filtered by category + search, 10 sort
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
		`${CATALOG_CACHE_PREFIX}${q.category}:${q.kind ?? ""}:${q.order}:${q.page}:${q.limit}`,
		CATALOG_CACHE_TTL_MS,
		() => loadCatalog(q, "")
	);
}

const isConsumableKind = (kind: string) =>
	CONSUMABLE_KIND_IDS.some((id) => id === kind);

/** What a category lists, of one kind of it when it has the one asked for. */
function categoryMatch({
	category,
	kind,
}: Pick<CatalogQuery, "category" | "kind">): Record<string, unknown> {
	if (category === "Any") {
		// A kind belongs to one category, so it says which one is meant.
		return kind
			? categoryMatch({
					category: isConsumableKind(kind) ? CONSUMABLE_TYPE : SITE_ITEM_TYPE,
					kind,
				})
			: {};
	}
	if (category === SITE_ITEM_TYPE) {
		// One category for everything worn on the website (#1781).
		// "pose", "still" and "moving" are several stored kinds (#1968).
		const poses = poseKindsOf(kind ?? "");
		const worn: readonly SiteItemKind[] =
			poses.length > 0 ? poses : SITE_ITEM_KINDS.filter((k) => k === kind);
		return {
			type: { $in: [...SITE_LOOK_TYPES] },
			...(worn.length > 0
				? { function: { $in: worn.flatMap(siteItemFunctionsOfKind) } }
				: {}),
		};
	}
	// Tools and Paint Cans are in Consumable; an old name of one ("Strangifier")
	// is its sub-category (#1829).
	const old = consumableKindOf(category);
	if (old || category === CONSUMABLE_TYPE) {
		return { type: { $in: [...consumableTypes(old?.id ?? kind)] } };
	}
	return { type: category };
}

async function loadCatalog(q: CatalogQuery, search: string) {
	const match = { ...inShopFilter(), ...categoryMatch(q) };
	const pipeline: PipelineStage[] = [{ $match: match }];
	if (search) {
		pipeline.push({ $match: itemSearchFilter(search) });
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
		await withSoldThisWeek((result?.items ?? []).map(serializeItem)),
		result?.total[0]?.n ?? 0,
		q
	);
}

/** load_shop_item.php: one item (inspect modal). */
export async function getItemDetail(ref: string) {
	const item = await getStoreItem(ref);
	const [numbers, variants] = await Promise.all([
		itemNumbers(String(item._id)),
		rarityVariants(item),
	]);
	return {
		...serializeItem(item),
		/** Sold, in circulation and owned by how many (#1631). */
		numbers,
		/** Buy-now / add-to-cart allowed. */
		purchasable: isInShopNow(item),
		variants,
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
		{ ...inShopFilter(), $or: [{ _id: base }, { parentId: base }] },
		{
			_id: 1,
			currency: 1,
			currencyPrice: 1,
			image: 1,
			name: 1,
			price: 1,
			quality: 1,
			sale: 1,
		}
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
				...(s.currency ? { currency: s.currency } : {}),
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
	const onSale = onSaleFilter();
	const [plus, giftcards, exppacks] = await Promise.all([
		StoreItemModel.find({ ...plusGiftFilter, ...onSale })
			.sort(sortBy(["price", 1], ["_id", 1]))
			.lean<StoreItemLean[]>(),
		StoreItemModel.find({ ...giftCardFilter, ...onSale })
			.sort(sortBy(["price", 1], ["_id", 1]))
			.lean<StoreItemLean[]>(),
		StoreItemModel.find({ ...expPackFilter, ...onSale })
			.sort(sortBy(["price", 1], ["_id", 1]))
			.lean<StoreItemLean[]>(),
	]);
	return {
		exppacks: exppacks.map(serializeItem),
		giftcards: giftcards.map(serializeItem),
		plus: plus.map(serializeItem),
	};
}
