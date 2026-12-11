// Supply Store: which items staff may put in an offer, and the item search
// of the offer form.
//
// The rule follows the Challenge Factory's (docs/staff-roles.md): admins
// offer ordinary items, at most 5 copies of one item per order. Gift cards,
// Titan+ passes and EXP packs turn into credits, Titan+ time and XP when
// used, so an offer holding one is root only. Titanium items are never sold.
import type { SupplyItemSearch } from "@hype/contracts/supply";
import { SUPPLY_NON_ROOT_LINE_QUANTITY } from "@hype/contracts/supply";
import { StoreItemModel } from "@hype/db";
import { escapeRegex } from "@hype/db/lib/text";

import { VALUE_ITEM_FUNCTION_RE } from "../../challenges/factory-rewards";
import { CommerceError } from "../errors";
import type { StoreItemLean } from "../items";
import { cleanItemName } from "../items";
import { sortBy } from "../sort";

/** The shop's own classes of value items (gift cards, Titan+ passes, EXP packs). */
const SHOP_VALUE_FUNCTION_RE = /gift|exppack|plus/iu;
const EXCLUDED_QUALITY = "Titanium";

export const isValueItem = (item: Pick<StoreItemLean, "function">): boolean => {
	const fn = item.function ?? "";
	return VALUE_ITEM_FUNCTION_RE.test(fn) || SHOP_VALUE_FUNCTION_RE.test(fn);
};

export const rootOnly = (message: string) =>
	new CommerceError(403, "ROOT_ONLY", message);

export interface OfferLineInput {
	itemId: string;
	quantity: number;
}

/**
 * Check the items a staff member puts in an offer. Returns the lines as text
 * for the staff log and whether the offer holds value items (stored on the
 * offer: such an offer stays root only).
 */
export async function assertOfferItems(
	lines: OfferLineInput[],
	isRoot: boolean
): Promise<{ names: string; valueItems: boolean }> {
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
		"name quality function"
	).lean<StoreItemLean[]>();
	if (items.length !== ids.length) {
		throw new CommerceError(
			400,
			"INVALID_ITEMS",
			"One or more items do not exist"
		);
	}
	if (items.some((i) => i.quality === EXCLUDED_QUALITY)) {
		throw new CommerceError(
			400,
			"INVALID_ITEMS",
			"Titanium items cannot be sold in the Supply Store"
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
			name: { $options: "i", $regex: escapeRegex(q) },
			quality: { $ne: EXCLUDED_QUALITY },
		},
		"name quality image type function"
	)
		.sort(sortBy(["name", 1], ["_id", 1]))
		.limit(60)
		.lean<StoreItemLean[]>();
	return {
		items: rows
			.filter((i) => isRoot || !isValueItem(i))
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
