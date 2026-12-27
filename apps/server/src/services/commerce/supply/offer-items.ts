// Supply Store: which items staff may put in an offer, and the item search
// of the offer form.
//
// The rule follows the Campaigns page's (docs/staff-roles.md): admins
// offer ordinary items, at most 5 copies of one item per order. Gift cards,
// Titan+ passes and EXP packs turn into credits, Titan+ time and XP when
// used, so an offer holding one is root only. Titanium and Iconic items and items
// that give a random item (../random-items, #1770) are never sold.
// An offer takes as long to arrive as its slowest item (./delivery-times).
import { MOMENT_QUALITIES, STAFF_QUALITIES } from "@hype/contracts/items";
import {
	SUPPLY_NON_ROOT_LINE_QUANTITY,
	type SupplyItemSearch,
} from "@hype/contracts/supply";
import { itemSearchFilter, StoreItemModel } from "@hype/db";

import { CommerceError } from "../errors";
import {
	cleanItemName,
	isSoldInShop,
	type StoreItemLean,
	VALUE_FUNCTION,
} from "../items";
import { givesRandomItem } from "../random-items";
import { sortBy } from "../sort";
import type { ClientSession } from "../types";
import type { BundleItem } from "./delivery-times";

const EXCLUDED_QUALITIES: readonly string[] = [
	...STAFF_QUALITIES,
	...MOMENT_QUALITIES,
];

/** Gift cards, Titan+ passes and EXP packs, by the shop's own rule. */
export const isValueItem = (item: Pick<StoreItemLean, "function">): boolean =>
	VALUE_FUNCTION.test(item.function ?? "");

export const rootOnly = (message: string) =>
	new CommerceError(403, "ROOT_ONLY", message);

/** Fields of an item its delivery time reads (bundleOf). */
const BUNDLE_FIELDS = "quality function price currency currencyPrice retiredAt";

/** The items of an offer as its delivery time sees them. */
export const bundleOf = (items: readonly StoreItemLean[]): BundleItem[] =>
	items.map((item) => ({
		buyable: isSoldInShop(item) || isValueItem(item),
		quality: item.quality ?? "Common",
	}));

/** The items of an offer by id (deleted items left out), for its delivery time. */
export async function loadBundle(
	itemIds: readonly unknown[],
	session?: ClientSession | null
): Promise<BundleItem[]> {
	const items = await StoreItemModel.find(
		{ _id: { $in: itemIds } },
		BUNDLE_FIELDS,
		{ session }
	).lean<StoreItemLean[]>();
	return bundleOf(items);
}

export interface OfferLineInput {
	itemId: string;
	quantity: number;
}

/**
 * Check the items a staff member puts in an offer. Returns the lines as text
 * for the staff log, whether the offer holds value items (stored on the
 * offer: such an offer stays root only) and the items for its delivery time.
 */
export async function assertOfferItems(
	lines: OfferLineInput[],
	isRoot: boolean
): Promise<{ bundle: BundleItem[]; names: string; valueItems: boolean }> {
	const ids = lines.map((l) => l.itemId.toLowerCase());
	if (new Set(ids).size !== ids.length) {
		throw new CommerceError(
			400,
			"INVALID_ITEMS",
			"List each item once and set its quantity"
		);
	}
	const items = await StoreItemModel.find(
		{ _id: { $in: ids } },
		`name ${BUNDLE_FIELDS}`
	).lean<StoreItemLean[]>();
	if (items.length !== ids.length) {
		throw new CommerceError(
			400,
			"INVALID_ITEMS",
			"One or more items do not exist"
		);
	}
	const unsold = items.find((i) =>
		EXCLUDED_QUALITIES.includes(i.quality ?? "")
	);
	if (unsold) {
		throw new CommerceError(
			400,
			"INVALID_ITEMS",
			`${unsold.quality} items cannot be sold in the Supply Store`
		);
	}
	const random = items.find(givesRandomItem);
	if (random) {
		throw new CommerceError(
			400,
			"INVALID_ITEMS",
			`${cleanItemName(random.name)} gives a random item, so it cannot be sold`
		);
	}
	const valueItems = items.some(isValueItem);
	if (!isRoot && valueItems) {
		throw rootOnly(
			"Gift cards, Titan+ passes and EXP packs can only be offered by root"
		);
	}
	if (
		!isRoot &&
		lines.some((l) => l.quantity > SUPPLY_NON_ROOT_LINE_QUANTITY)
	) {
		throw rootOnly(
			`Only root can put more than ${SUPPLY_NON_ROOT_LINE_QUANTITY} copies of one item in an offer`
		);
	}
	const byId = new Map(items.map((i) => [String(i._id), i]));
	return {
		bundle: bundleOf(items),
		names: lines
			.map((l) => {
				const item = byId.get(l.itemId.toLowerCase());
				return `${l.quantity} × ${cleanItemName(item?.name ?? "")}`;
			})
			.join(", "),
		valueItems,
	};
}

/** Item search of the offer form (3+ characters). */
export async function searchOfferItems(
	query: string,
	isRoot: boolean
): Promise<SupplyItemSearch> {
	const q = query.trim();
	if (q.length < 3) {
		return { items: [] };
	}
	const rows = await StoreItemModel.find(
		{
			...itemSearchFilter(q),
			quality: { $nin: [...EXCLUDED_QUALITIES] },
		},
		"name quality image type function"
	)
		.sort(sortBy(["name", 1], ["_id", 1]))
		.limit(60)
		.lean<StoreItemLean[]>();
	return {
		items: rows
			.filter((i) => !givesRandomItem(i) && (isRoot || !isValueItem(i)))
			.slice(0, 30)
			.map((i) => ({
				id: String(i._id),
				image: i.image ?? "",
				name: cleanItemName(i.name),
				quality: i.quality ?? "Common",
				type: i.type ?? "",
			})),
	};
}
