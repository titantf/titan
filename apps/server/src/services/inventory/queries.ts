// Read side of the inventory package (inventory grid, inspect, chests, cards).
// The collection book lives in ./collection-book.ts, the loadout view in
// ./loadout.ts.
import type { CollectionSlotModel } from "@hype/db";
import {
	BankItemModel,
	InventoryItemModel,
	ITEM_QUALITIES,
	mongoose,
	StoreItemModel,
} from "@hype/db";
import type { InventoryMode, ItemDefView, StoreItemLike } from "./catalog";
import {
	CARD_SERIES,
	isPreviewableType,
	isSellable,
	primaryAction,
	sellPrice,
	slotsForType,
	toItemDefView,
} from "./catalog";
import type { CatalogItem } from "./catalog-cache";
import { storeCatalog } from "./catalog-cache";
import { keptLevel } from "./levels";
import type { SortDir } from "./sort";

type ObjectId = mongoose.Types.ObjectId;
type Id = string | ObjectId;

export const oid = (id: Id) =>
	typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

/* ----------------------------- inventory grid ----------------------------- */

export interface InventoryRow extends ItemDefView {
	/** Copies (grouped mode / loadout picker). */
	count: number;
	favourite: boolean;
	/** InventoryItem _id (first copy when grouped). */
	id: string;
	/** This copy's level (absent when grouped or the item has no level). */
	level?: number | null;
}

export interface ListInventoryInput {
	category?: string;
	limit: number;
	mode: InventoryMode;
	order: number;
	page: number;
	search?: string;
}

export const RARITY_HIGH_FIRST = [...ITEM_QUALITIES].reverse();

/* Ordering ------------------------------------------------------------------
 * Primary order, then item_quality ASC (legacy secondary sort), then newest
 * copy first. Name / price / rarity / quality come from the item definition,
 * so every copy of one item shares them: rows are ordered by definition first
 * (a "tie class" = definitions with equal keys) and by `_id` inside a class.
 * The catalog is joined in memory (./catalog-cache) and only the copies on the
 * requested page are read from store_inventory — the old `$lookup` + `$sort`
 * over the whole backpack made each page cost O(inventory).
 */
type SortKey = (item: CatalogItem) => number | string;

const rarityOf = (item: CatalogItem) =>
	RARITY_HIGH_FIRST.indexOf(item.quality as never);

const PRIMARY: Record<number, [SortKey, SortDir] | null> = {
	1: [(i) => i.name, 1],
	2: [(i) => i.name, -1],
	3: null,
	4: null,
	5: [(i) => i.price, -1],
	6: [(i) => i.price, 1],
	7: [rarityOf, 1],
	8: [rarityOf, -1],
};

/** Copy order inside a tie class (`_id` direction). */
const idDirection = (order: number): SortDir => (order === 4 ? 1 : -1);

const cmp = (a: number | string, b: number | string): number => {
	if (a === b) {
		return 0;
	}
	if (typeof a === typeof b) {
		return a < b ? -1 : 1;
	}
	// BSON order: numbers sort before strings.
	return typeof a === "number" ? -1 : 1;
};

/** Definition order for `order` (0 = same tie class). */
function compareDefs(order: number, a: CatalogItem, b: CatalogItem): number {
	const primary = PRIMARY[order] === undefined ? PRIMARY[1] : PRIMARY[order];
	if (!primary) {
		return 0;
	}
	const [key, dir] = primary;
	return cmp(key(a), key(b)) * dir || cmp(a.quality, b.quality);
}

const cmpId = (a: string, b: string): number => {
	if (a === b) {
		return 0;
	}
	return a < b ? -1 : 1;
};

/** In-memory form of the legacy search (UPPER(quality name) LIKE / name ILIKE). */
function matchesSearch(item: CatalogItem, search: string): boolean {
	return (
		item.searchName.includes(search.toUpperCase()) ||
		item.name.toLowerCase().includes(search.toLowerCase())
	);
}

interface OwnedDef {
	count: number;
	/** Oldest copy (`_id` of the grouped row). */
	firstId: string;
	item: CatalogItem;
}

/**
 * Copies per item definition for one owner. `$group` on `itemId` / `_id` only,
 * so it is answered from the {userId, itemId, _id} (or {userId, favourite,
 * itemId, _id}) index without reading a document.
 */
async function ownedDefs(
	match: Record<string, unknown>
): Promise<{ defs: OwnedDef[]; orphans: boolean }> {
	const rows = await InventoryItemModel.aggregate<{
		_id: ObjectId;
		firstId: ObjectId;
		n: number;
	}>([
		{ $match: match },
		{ $group: { _id: "$itemId", firstId: { $min: "$_id" }, n: { $sum: 1 } } },
	]);
	const catalog = await storeCatalog(rows.map((r) => String(r._id)));
	const defs: OwnedDef[] = [];
	let orphans = false;
	for (const row of rows) {
		const item = catalog.get(String(row._id));
		if (item) {
			defs.push({ count: row.n, firstId: String(row.firstId), item });
		} else {
			// Rows whose definition is gone are not listed (legacy INNER JOIN).
			orphans = true;
		}
	}
	return { defs, orphans };
}

interface CopyRow {
	_id: ObjectId;
	favourite?: boolean;
	itemId: ObjectId;
	level?: number | null;
}

/** `limit` copies of a tie class, skipping `skip`, newest (or oldest) first. */
function classCopies(
	match: Record<string, unknown>,
	itemIds: string[] | null,
	dir: SortDir,
	skip: number,
	limit: number
): Promise<CopyRow[]> {
	const filter = { ...match };
	if (itemIds) {
		filter.itemId =
			itemIds.length === 1
				? oid(itemIds[0] as string)
				: { $in: itemIds.map(oid) };
	}
	let query = InventoryItemModel.find(filter, {
		_id: 1,
		favourite: 1,
		itemId: 1,
		level: 1,
	})
		.sort({ _id: dir })
		.limit(limit);
	if (skip > 0) {
		query = query.skip(skip);
	}
	return query.lean<CopyRow[]>();
}

interface PageRow {
	count: number;
	favourite: boolean;
	id: string;
	item: CatalogItem;
	/** The copy's level (copies view only). */
	level?: number | null;
}

interface PageQuery {
	match: Record<string, unknown>;
	order: number;
	skip: number;
	take: number;
}

/** Grouped mode: one row per definition, identified by its oldest copy. */
async function groupedPage(
	defs: OwnedDef[],
	q: PageQuery
): Promise<{ rows: PageRow[]; total: number }> {
	const dir = idDirection(q.order);
	defs.sort(
		(a, b) =>
			compareDefs(q.order, a.item, b.item) || cmpId(a.firstId, b.firstId) * dir
	);
	const page = defs.slice(q.skip, q.skip + q.take);
	const favourites = new Set<string>();
	if (page.length > 0) {
		const ids = await InventoryItemModel.distinct("itemId", {
			...q.match,
			favourite: true,
			itemId: { $in: page.map((d) => oid(d.item.id)) },
		});
		for (const id of ids) {
			favourites.add(String(id));
		}
	}
	return {
		rows: page.map((d) => ({
			count: d.count,
			favourite: favourites.has(d.item.id),
			id: d.firstId,
			item: d.item,
		})),
		total: defs.length,
	};
}

/** Definitions with equal sort keys, in order (their copies interleave by _id). */
function tieClasses(defs: OwnedDef[], order: number): OwnedDef[][] {
	defs.sort((a, b) => compareDefs(order, a.item, b.item));
	const classes: OwnedDef[][] = [];
	for (const def of defs) {
		const last = classes.at(-1);
		const head = last?.[0];
		if (last && head && compareDefs(order, head.item, def.item) === 0) {
			last.push(def);
		} else {
			classes.push([def]);
		}
	}
	return classes;
}

/**
 * One row per copy: walk the tie classes to the requested window and read
 * only the copies inside it (definitions entirely on the page in one query,
 * partially covered classes with skip/limit on their index range).
 */
async function copiesPage(
	defs: OwnedDef[],
	q: PageQuery & { filtered: boolean }
): Promise<{ rows: PageRow[]; total: number }> {
	const dir = idDirection(q.order);
	const classes = tieClasses(defs, q.order);
	const end = q.skip + q.take;
	const reads: Promise<CopyRow[]>[] = [];
	const whole: string[] = [];
	let offset = 0;
	for (const cls of classes) {
		const size = cls.reduce((n, d) => n + d.count, 0);
		const from = Math.max(q.skip, offset);
		const to = Math.min(end, offset + size);
		if (from < to) {
			const ids = cls.map((d) => d.item.id);
			if (from === offset && to === offset + size && cls.length === 1) {
				whole.push(...ids);
			} else {
				// Every owned, listed definition in one class: no id filter needed.
				const all = !q.filtered && classes.length === 1;
				reads.push(
					classCopies(q.match, all ? null : ids, dir, from - offset, to - from)
				);
			}
		}
		offset += size;
	}
	if (whole.length > 0) {
		reads.push(classCopies(q.match, whole, dir, 0, end - q.skip));
	}
	const copies = (await Promise.all(reads)).flat();
	const catalog = new Map(defs.map((d) => [d.item.id, d.item]));
	const rows: PageRow[] = [];
	for (const copy of copies) {
		const item = catalog.get(String(copy.itemId));
		if (item) {
			rows.push({
				count: 1,
				favourite: Boolean(copy.favourite),
				id: String(copy._id),
				item,
				level: keptLevel(copy.level),
			});
		}
	}
	rows.sort(
		(a, b) => compareDefs(q.order, a.item, b.item) || cmpId(a.id, b.id) * dir
	);
	return { rows, total: offset };
}

/** load_inventory_items.php as a paginated JSON list. */
export async function listInventory(userId: Id, input: ListInventoryInput) {
	const match: Record<string, unknown> = { userId: oid(userId) };
	// Quick sell / quick delete only show unfavourited items with a price.
	const sellOrDelete = input.mode === "sell" || input.mode === "delete";
	if (sellOrDelete) {
		match.favourite = false;
	}
	const category =
		input.category && input.category !== "Any" ? input.category : null;
	const search = input.search?.trim() ?? "";
	const { defs: owned, orphans } = await ownedDefs(match);
	const defs = owned.filter(
		({ item }) =>
			(!category || item.type === category) &&
			(!sellOrDelete || item.price > 0) &&
			(!search || matchesSearch(item, search))
	);
	const q: PageQuery = {
		match,
		order: input.order,
		skip: (input.page - 1) * input.limit,
		take: input.limit,
	};
	const { rows, total } =
		input.mode === "group"
			? await groupedPage(defs, q)
			: await copiesPage(defs, {
					...q,
					filtered: orphans || defs.length < owned.length,
				});
	const items: InventoryRow[] = rows.map((row) => ({
		...toItemDefView(row.item),
		count: row.count,
		favourite: row.favourite,
		id: row.id,
		...(row.level === undefined ? {} : { level: row.level }),
	}));
	return {
		items,
		limit: input.limit,
		page: input.page,
		pages: Math.max(1, Math.ceil(total / input.limit)),
		total,
	};
}

/** Total items + backpack size for the header. */
export async function inventorySummary(userId: Id) {
	const [total, held] = await Promise.all([
		InventoryItemModel.countDocuments({ userId }),
		// Copies a game, a giveaway, the lottery or a mystery box holds.
		BankItemModel.countDocuments({ deleted: false, locked: true, userId }),
	]);
	return { held, total };
}

/* --------------------------------- inspect -------------------------------- */

export async function inspectItem(inventoryId: Id) {
	const row = await InventoryItemModel.findById(inventoryId).lean();
	if (!row) {
		return null;
	}
	const item = await StoreItemModel.findById(row.itemId).lean();
	if (!item) {
		return null;
	}
	const view = toItemDefView(item as StoreItemLike);
	return {
		actions: {
			equipSlots: slotsForType(view.type),
			preview: isPreviewableType(view.type),
			primary: primaryAction(view),
			sellable: isSellable(item),
			sellPrice: sellPrice(item, row.paidPrice),
		},
		item: {
			...view,
			count: 1,
			favourite: row.favourite,
			id: String(row._id),
			level: keptLevel(row.level) ?? null,
		} satisfies InventoryRow,
		ownerId: String(row.userId),
	};
}

/* ------------------------------ trading cards ----------------------------- */

export async function ownedCounts(
	model: typeof InventoryItemModel | typeof CollectionSlotModel,
	userId: Id,
	itemIds?: ObjectId[]
): Promise<Map<string, number>> {
	const match: Record<string, unknown> = { userId: oid(userId) };
	if (itemIds) {
		match.itemId = { $in: itemIds };
	}
	const rows = await (model as typeof InventoryItemModel).aggregate<{
		_id: ObjectId;
		n: number;
	}>([{ $match: match }, { $group: { _id: "$itemId", n: { $sum: 1 } } }]);
	return new Map(rows.map((r) => [String(r._id), r.n]));
}

/** load_trading_cards.php */
export function listCardSeries(userId: Id) {
	return Promise.all(
		CARD_SERIES.map(async (series) => {
			const ranges = series.set.ranges ?? [];
			const cards = await StoreItemModel.find({
				$or: ranges.map(([lo, hi]) => ({ legacyId: { $gte: lo, $lte: hi } })),
			})
				.sort({ legacyId: 1 })
				.lean();
			const counts = await ownedCounts(
				InventoryItemModel,
				userId,
				cards.map((c) => c._id)
			);
			const views = cards.map((card) => {
				const view = toItemDefView(card as StoreItemLike);
				return {
					...view,
					count: counts.get(view.itemId) ?? 0,
					fullImage: view.image.replace(".png", "_full.jpg"),
				};
			});
			const owned = views.filter((v) => v.count > 0).length;
			return {
				cards: views,
				craftable: views.length > 0 && owned === views.length,
				id: series.id,
				owned,
				title: series.title,
				total: views.length,
			};
		})
	);
}
