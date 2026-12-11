// Read side of the staff Items manager: the filtered, sorted list with the
// counts for its chips and tiles, one item with its facts and history, and
// the lists the editor needs.
import { ITEM_QUALITIES } from "@hype/contracts/items";
import type { ItemKindGroup } from "@hype/contracts/staff-item-kinds";
import {
	ITEM_EXP_MAX,
	ITEM_GIFT_MAX_DOLLARS,
} from "@hype/contracts/staff-item-kinds";
import { STAFF_ITEM_PRICE_MAX } from "@hype/contracts/staff-item-registry";
import type {
	StaffItemDetail,
	StaffItemSort,
	StaffItemState,
	StaffItemStats,
	StaffItemsMeta,
} from "@hype/contracts/staff-items";
import { mongoose, StoreItemChangeModel, StoreItemModel } from "@hype/db";
import { escapeRegex, isObjectIdString } from "@hype/db/lib/text";
import { CONSUMABLE_FUNCTIONS } from "@hype/game-contract";

import { LOADOUT_SLOTS, slotsForType } from "../catalog";
import type { SortDir } from "../sort";
import { sortSpec } from "../sort";
import type { StaffItemChangeDoc, StaffItemDoc } from "./dto";
import { toStaffItemChange, toStaffItemRecord, toStaffItemRow } from "./dto";
import {
	factsOf,
	listedByItem,
	ownedByItem,
	ownedTotalsCached,
	rewardItemIds,
} from "./facts";
import {
	CHEST_FUNCTIONS,
	kindGroupFilter,
	SPECIAL_FUNCTIONS,
} from "./function-patterns";
import { STAFF_ITEM_TYPES, staffItemNotFound } from "./rules";

type ObjectId = mongoose.Types.ObjectId;
type Filter = Record<string, unknown>;

const HISTORY_MAX = 50;
const LEGACY_ID = /^\d{1,9}$/u;
const NOT_RETIRED = { retiredAt: null };
const PRICED = { price: { $gt: 0 } };

/** Mongo filter of a `state=` value (see STAFF_ITEM_STATES). */
export function stateFilter(state: StaffItemState): Filter {
	switch (state) {
		case "shop":
			return { ...PRICED, ...NOT_RETIRED };
		case "discounted":
			return { ...PRICED, ...NOT_RETIRED, sale: { $gt: 0 } };
		case "hidden":
			return { ...NOT_RETIRED, price: { $not: { $gt: 0 } } };
		case "retired":
			return { retiredAt: { $ne: null } };
		case "featured":
			return { featured: true };
		case "giftable":
			return { isGiftable: true };
		case "marketable":
			return { isMarketable: true };
		default:
			return { isTradable: true };
	}
}

/** Each order has an index on StoreItem (packages/db/src/models/items.ts). */
const SORTS: Record<
	Exclude<StaffItemSort, "owned">,
	Record<string, SortDir>
> = {
	name: sortSpec(["name", 1], ["_id", 1]),
	newest: sortSpec(["createdAt", -1], ["_id", -1]),
	priceHigh: sortSpec(["price", -1], ["_id", -1]),
	priceLow: sortSpec(["price", 1], ["_id", 1]),
	sold: sortSpec(["sold", -1], ["_id", 1]),
};

export interface StaffItemListQuery {
	kind?: ItemKindGroup;
	limit: number;
	page: number;
	q?: string;
	quality?: string;
	slot?: number;
	sort: StaffItemSort;
	state?: StaffItemState;
	type?: string;
}

/** Name (with or without colour codes), "QUALITY NAME", an id or a legacy id. */
function searchFilter(q: string): Filter {
	const or: Filter[] = [
		{ name: { $options: "i", $regex: escapeRegex(q) } },
		{ searchName: { $regex: escapeRegex(q.toUpperCase()) } },
	];
	if (isObjectIdString(q)) {
		// Cast here: the quality counts run in an aggregate, which does not.
		or.push({ _id: new mongoose.Types.ObjectId(q) });
	}
	if (LEGACY_ID.test(q)) {
		or.push({ legacyId: Number(q) });
	}
	return { $or: or };
}

function filtersOf(query: StaffItemListQuery): {
	all: Filter;
	withoutQuality: Filter;
} {
	const and: Filter[] = [];
	if (query.q) {
		and.push(searchFilter(query.q));
	}
	if (query.type) {
		and.push({ type: query.type });
	}
	if (query.slot !== undefined) {
		and.push({ loadoutSlot: query.slot });
	}
	if (query.state) {
		and.push(stateFilter(query.state));
	}
	if (query.kind) {
		and.push(kindGroupFilter(query.kind));
	}
	const withoutQuality = and.length > 0 ? { $and: and } : {};
	const all = query.quality
		? { $and: [...and, { quality: query.quality }] }
		: withoutQuality;
	return { all, withoutQuality };
}

/** One page in the "Most owned" order (totals from the cached aggregate). */
async function pageByOwned(
	filter: Filter,
	skip: number,
	limit: number
): Promise<StaffItemDoc[]> {
	const [ids, totals] = await Promise.all([
		StoreItemModel.find(filter, { _id: 1 }).lean<{ _id: ObjectId }[]>(),
		ownedTotalsCached(),
	]);
	const ordered = ids
		.map((doc) => String(doc._id))
		.sort((a, b) => {
			const diff = (totals.get(b) ?? 0) - (totals.get(a) ?? 0);
			return diff === 0 ? a.localeCompare(b) : diff;
		})
		.slice(skip, skip + limit);
	const docs = await StoreItemModel.find({ _id: { $in: ordered } }).lean<
		StaffItemDoc[]
	>();
	const byId = new Map(docs.map((doc) => [String(doc._id), doc]));
	return ordered.flatMap((id) => byId.get(id) ?? []);
}

async function statsOf(): Promise<StaffItemStats> {
	const [total, shop, retired, rewards] = await Promise.all([
		StoreItemModel.countDocuments({}),
		StoreItemModel.countDocuments(stateFilter("shop")),
		StoreItemModel.countDocuments(stateFilter("retired")),
		rewardItemIds(),
	]);
	return { retired, rewards: rewards.size, shop, total };
}

/** GET /items: one page, the count per quality and the four tiles. */
export async function listStaffItems(query: StaffItemListQuery) {
	const { all, withoutQuality } = filtersOf(query);
	const skip = (query.page - 1) * query.limit;
	const [docs, total, qualities, stats] = await Promise.all([
		query.sort === "owned"
			? pageByOwned(all, skip, query.limit)
			: StoreItemModel.find(all)
					.sort(SORTS[query.sort])
					.skip(skip)
					.limit(query.limit)
					.lean<StaffItemDoc[]>(),
		StoreItemModel.countDocuments(all),
		StoreItemModel.aggregate<{ _id: string | null; n: number }>([
			{ $match: withoutQuality },
			{ $group: { _id: "$quality", n: { $sum: 1 } } },
		]),
		statsOf(),
	]);
	const ids = docs.map((doc) => doc._id as ObjectId);
	const [owned, listed] = await Promise.all([
		ownedByItem(ids),
		listedByItem(ids),
	]);
	const quality: Record<string, number> = {};
	for (const row of qualities) {
		quality[row._id ?? "Common"] = (quality[row._id ?? "Common"] ?? 0) + row.n;
	}
	return {
		counts: { quality },
		items: docs.map((doc) =>
			toStaffItemRow(doc, {
				listed: listed.get(String(doc._id))?.n ?? 0,
				owned: owned.get(String(doc._id)) ?? 0,
			})
		),
		stats,
		total,
	};
}

/** GET /items/:id: the definition, its facts and its history. */
export async function getStaffItem(id: string): Promise<StaffItemDetail> {
	const doc = await StoreItemModel.findById(id).lean<StaffItemDoc>();
	if (!doc) {
		throw staffItemNotFound();
	}
	const [facts, history] = await Promise.all([
		factsOf(doc),
		StoreItemChangeModel.find({ itemId: doc._id })
			.sort({ _id: -1 })
			.limit(HISTORY_MAX)
			.lean<StaffItemChangeDoc[]>(),
	]);
	return {
		facts,
		history: history.map(toStaffItemChange),
		item: toStaffItemRecord(doc),
	};
}

/** GET /items/meta: the lists and limits behind the editor's inputs. */
export function staffItemsMeta(): StaffItemsMeta {
	return {
		chests: [...CHEST_FUNCTIONS],
		consumables: [...CONSUMABLE_FUNCTIONS],
		limits: {
			expMax: ITEM_EXP_MAX,
			giftMaxDollars: ITEM_GIFT_MAX_DOLLARS,
			priceMax: STAFF_ITEM_PRICE_MAX,
		},
		qualities: [...ITEM_QUALITIES],
		slots: LOADOUT_SLOTS.map((slot) => ({
			category: slot.category,
			label: slot.label,
			slot: slot.slot,
		})),
		specials: [...SPECIAL_FUNCTIONS],
		typeSlots: Object.fromEntries(
			STAFF_ITEM_TYPES.map(
				(type) => [type, slotsForType(type).map((slot) => slot.slot)] as const
			).filter(([, slots]) => slots.length > 0)
		),
		types: [...STAFF_ITEM_TYPES],
	};
}
