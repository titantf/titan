// The public item catalog (#1078): every item definition (the one StoreItem
// table the shop, inventory and collection book read), searchable and
// filterable, and one item's page with how to get it, its market value and
// how many copies exist. Read-only.
import type {
	CatalogBrief,
	CatalogDetail,
	CatalogItem,
	CatalogMine,
	CatalogPage,
	CatalogQuery,
} from "@hype/contracts/item-catalog-schemas";
import { InventoryItemModel, mongoose, StoreItemModel } from "@hype/db";
import { pageResult } from "@hype/db/lib/pagination";

import { itemRefFilter } from "../commerce/items";
import { legacyIdFilter } from "../inventory/catalog";
import type { StaffItemDoc } from "../inventory/staff-items/dto";
import {
	factsOf,
	listedByItem,
	rewardItemIds,
} from "../inventory/staff-items/facts";
import { sellableCopyId } from "../market/sellable-copy";
import type { TradableDef } from "../market/tradable";
import { cached } from "../stats/cache";
import {
	type CatalogEntry,
	catalogEntry,
	catalogFacets,
	filterCatalog,
	isCatalogItem,
	shownInCatalog,
} from "./list";
import {
	CATALOG_FIELDS,
	type CatalogDoc,
	cardSeriesOf,
	staticWays,
	toCatalogItem,
} from "./view";

type ObjectId = mongoose.Types.ObjectId;

/** How long one read of every definition is shared (as the HTTP cache). */
export const CATALOG_SNAPSHOT_TTL_MS = 60_000;
const SNAPSHOT_KEY = "items:catalog:snapshot";
/** Related items a detail page shows at most (variants, set members). */
const RELATED_MAX = 24;

interface Snapshot {
	entries: CatalogEntry[];
	facets: ReturnType<typeof catalogFacets>;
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
	const [docs, rewarded] = await Promise.all([
		StoreItemModel.find({}, CATALOG_FIELDS).lean<CatalogDoc[]>(),
		rewardItemIds(),
	]);
	const heldRetired = await heldRetiredIds(docs);
	const entries: CatalogEntry[] = [];
	for (const doc of docs) {
		const shown =
			isCatalogItem(doc) &&
			shownInCatalog(String(doc._id), Boolean(doc.retiredAt), heldRetired);
		if (!shown) {
			continue;
		}
		const item = toCatalogItem(doc, rewarded);
		if (item.name) {
			entries.push(catalogEntry(item, doc.createdAt));
		}
	}
	return { entries, facets: catalogFacets(entries) };
}

const snapshot = () =>
	cached(SNAPSHOT_KEY, CATALOG_SNAPSHOT_TTL_MS, loadSnapshot);

const NO_MARKET = { listed: 0, lowest: null };

/** One page of the catalog with the filters' values and market numbers. */
export async function listCatalogItems(
	query: CatalogQuery
): Promise<CatalogPage> {
	const { entries, facets } = await snapshot();
	const matched = filterCatalog(entries, query);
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
	self: ObjectId,
	rewarded: ReadonlySet<string>
): Promise<CatalogBrief[]> {
	const docs = await StoreItemModel.find(
		{ $and: [filter, { _id: { $ne: self } }] },
		CATALOG_FIELDS
	)
		.sort({ legacyId: 1, _id: 1 })
		.limit(RELATED_MAX)
		.lean<CatalogDoc[]>();
	return docs
		.filter(isCatalogItem)
		.map((doc) => brief(toCatalogItem(doc, rewarded)));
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
	const [rewarded, facts] = await Promise.all([
		rewardItemIds(),
		factsOf(doc as unknown as StaffItemDoc),
	]);
	const [variants, setItems] = await Promise.all([
		related({ $or: [{ _id: family }, { parentId: family }] }, id, rewarded),
		series ? related(legacyIdFilter(series.set), id, rewarded) : [],
	]);
	const item = toCatalogItem(doc, rewarded);
	// The shops first, then the reward tables one by one, then the pools
	// (factsOf lists the tables first, then the same fixed and random pools
	// staticWays reads).
	const ways = staticWays(doc);
	const shops = ways.filter(
		(w) => w.source === "shop" || w.source === "giftShop"
	);
	const tables = facts.rewards
		.filter((use) =>
			["challenge", "challengePack", "contract", "battlePass"].includes(
				use.source
			)
		)
		.map((use) => ({ ...use, source: "reward" as const }));
	return {
		circulation: { copies: facts.ownedCopies, owners: facts.ownedPlayers },
		item: {
			...item,
			market: { listed: facts.listed, lowest: facts.lowestListing },
		},
		setItems,
		sold: facts.sold,
		variants,
		ways: [...shops, ...tables, ...ways.filter((w) => !shops.includes(w))],
	};
}

/** Copies of an item in one player's backpack (the "You own it" line). */
export async function ownedCopies(
	ref: string,
	userId: ObjectId
): Promise<CatalogMine | null> {
	const doc = await StoreItemModel.findOne(itemRefFilter(ref), {
		_id: 1,
		function: 1,
		type: 1,
	}).lean<TradableDef & { _id: ObjectId }>();
	if (!doc) {
		return null;
	}
	const [copies, sellableId] = await Promise.all([
		InventoryItemModel.countDocuments({ itemId: doc._id, userId }),
		sellableCopyId(doc, userId),
	]);
	return { copies, sellableId };
}
