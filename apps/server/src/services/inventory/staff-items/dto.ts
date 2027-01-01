// Explicit DTOs of the staff Items manager: string ids, ISO dates, the stored
// values under `values` (the editor works on raw text, with colour codes).

import { itemImageUrl, MOMENT_QUALITIES } from "@hype/contracts/items";
import { itemKindGroupOf, itemKindOf } from "@hype/contracts/staff-item-kinds";
import {
	STAFF_ITEM_DEFAULTS,
	STAFF_ITEM_FIELD_BY_KEY,
	STAFF_ITEM_FIELD_KEYS,
	type StaffItemFieldKey,
	type StaffItemValues,
	staffItemSalePrice,
} from "@hype/contracts/staff-item-registry";
import type {
	StaffItemChange,
	StaffItemChangeAction,
	StaffItemRecord,
	StaffItemRow,
	StaffItemShopState,
} from "@hype/contracts/staff-items";
import { cleanItemName, type mongoose } from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";

import { otherCurrencyOf } from "../../commerce/items";
import { givesRandomItem } from "../../commerce/random-items";
import { isOnSaleNow, saleStateOf } from "../../commerce/sale-window";
import { LOOKALIKE_FUNCTION } from "../../commerce/unsold-looks";

type ObjectId = mongoose.Types.ObjectId;

/** A lean StoreItem as the staff services read it. */
export interface StaffItemDoc {
	_id: ObjectId;
	createdAt?: Date | null;
	legacyId?: unknown;
	retiredAt?: Date | null;
	searchName?: string | null;
	sold?: number | null;
	updatedAt?: Date | null;
	[field: string]: unknown;
}

/** The registry's fields of a document, with defaults for missing ones. */
export function valuesOf(doc: StaffItemDoc): StaffItemValues {
	const values: Record<string, boolean | number | string> = {
		...STAFF_ITEM_DEFAULTS,
	};
	for (const key of STAFF_ITEM_FIELD_KEYS) {
		const stored = doc[key];
		if (typeof stored === typeof STAFF_ITEM_DEFAULTS[key]) {
			values[key] = stored as boolean | number | string;
		}
	}
	return values as unknown as StaffItemValues;
}

/**
 * Sold in the shop now, kept out of it (a price of 0, it gives a random item:
 * ../../commerce/random-items, it looks the same as another pose:
 * ../../commerce/unsold-looks, no shop sells its rarity (#299), or this is not the time it is sold:
 * ../../commerce/sale-window), or retired.
 */
export function shopStateOf(doc: StaffItemDoc): StaffItemShopState {
	if (doc.retiredAt) {
		return "retired";
	}
	const values = valuesOf(doc);
	const priced = values.price > 0 || otherCurrencyOf(values) !== null;
	const fn = typeof doc.function === "string" ? doc.function : "";
	return priced &&
		isOnSaleNow(values) &&
		!givesRandomItem({ function: fn }) &&
		!LOOKALIKE_FUNCTION.test(fn) &&
		!(MOMENT_QUALITIES as readonly string[]).includes(values.quality)
		? "shop"
		: "hidden";
}

const legacyIdOf = (doc: StaffItemDoc): number | null =>
	typeof doc.legacyId === "number" ? doc.legacyId : null;

export function toStaffItemRecord(doc: StaffItemDoc): StaffItemRecord {
	const values = valuesOf(doc);
	return {
		createdAt: isoOrNull(doc.createdAt),
		group: itemKindGroupOf(values.type, values.function),
		id: String(doc._id),
		imageUrl: itemImageUrl(values.image),
		kind: itemKindOf(values.type, values.function),
		legacyId: legacyIdOf(doc),
		retiredAt: isoOrNull(doc.retiredAt),
		saleWindow: saleStateOf(values),
		searchName: doc.searchName ?? "",
		sold: Math.trunc(doc.sold ?? 0),
		state: shopStateOf(doc),
		updatedAt: isoOrNull(doc.updatedAt),
		values,
	};
}

export function toStaffItemRow(
	doc: StaffItemDoc,
	counts: { listed: number; owned: number }
): StaffItemRow {
	const values = valuesOf(doc);
	return {
		createdAt: isoOrNull(doc.createdAt),
		currency: values.currency,
		currencyPrice: values.currencyPrice,
		featured: values.featured,
		function: values.function,
		group: itemKindGroupOf(values.type, values.function),
		id: String(doc._id),
		image: itemImageUrl(values.image),
		isGiftable: values.isGiftable,
		isMarketable: values.isMarketable,
		isTradable: values.isTradable,
		kind: itemKindOf(values.type, values.function),
		legacyId: legacyIdOf(doc),
		listed: counts.listed,
		name: cleanItemName(values.name),
		owned: counts.owned,
		price: values.price,
		quality: values.quality,
		retiredAt: isoOrNull(doc.retiredAt),
		sale: values.sale,
		salePrice: staffItemSalePrice(values.price, values.sale),
		saleWindow: saleStateOf(values),
		sold: Math.trunc(doc.sold ?? 0),
		state: shopStateOf(doc),
		type: values.type,
	};
}

export interface StaffItemChangeDoc {
	_id: ObjectId;
	action: string;
	actorId: ObjectId;
	actorName?: string | null;
	/** Schema default `[]`, so always present on a stored row. */
	changes: { after?: unknown; before?: unknown; field: string }[];
	createdAt?: Date | null;
	itemId: ObjectId;
	ownedCopies?: number | null;
	ownedPlayers?: number | null;
	reason?: string | null;
	revertOf?: ObjectId | null;
	sourceItemId?: ObjectId | null;
	submissionId?: ObjectId | null;
}

const scalar = (value: unknown): boolean | number | string =>
	typeof value === "boolean" || typeof value === "number"
		? value
		: String(value ?? "");

export function toStaffItemChange(doc: StaffItemChangeDoc): StaffItemChange {
	return {
		action: doc.action as StaffItemChangeAction,
		actor: { id: String(doc.actorId), name: doc.actorName ?? "" },
		at: isoOrNull(doc.createdAt) ?? "",
		changes: doc.changes.map((change) => ({
			after: scalar(change.after),
			before: scalar(change.before),
			field: change.field as StaffItemFieldKey,
			label:
				STAFF_ITEM_FIELD_BY_KEY[change.field as StaffItemFieldKey]?.label ??
				change.field,
		})),
		id: String(doc._id),
		ownedCopies: Math.trunc(doc.ownedCopies ?? 0),
		ownedPlayers: Math.trunc(doc.ownedPlayers ?? 0),
		reason: doc.reason ?? "",
		revertOf: doc.revertOf ? String(doc.revertOf) : null,
		submissionId: doc.submissionId ? String(doc.submissionId) : null,
	};
}
