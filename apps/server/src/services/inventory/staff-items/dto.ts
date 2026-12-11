// Explicit DTOs of the staff Items manager: string ids, ISO dates, the stored
// values under `values` (the editor works on raw text, with colour codes).
import { itemImageUrl } from "@hype/contracts/items";
import { itemKindGroupOf, itemKindOf } from "@hype/contracts/staff-item-kinds";
import type {
	StaffItemFieldKey,
	StaffItemValues,
} from "@hype/contracts/staff-item-registry";
import {
	STAFF_ITEM_DEFAULTS,
	STAFF_ITEM_FIELD_BY_KEY,
	STAFF_ITEM_FIELD_KEYS,
	staffItemSalePrice,
} from "@hype/contracts/staff-item-registry";
import type {
	StaffItemChange,
	StaffItemChangeAction,
	StaffItemRecord,
	StaffItemRow,
	StaffItemShopState,
} from "@hype/contracts/staff-items";
import type { mongoose } from "@hype/db";
import { cleanItemName } from "@hype/db";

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

const iso = (date: Date | null | undefined): string | null =>
	date ? new Date(date).toISOString() : null;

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

/** Sold in the shop now, kept out of it by a price of 0, or retired. */
export function shopStateOf(doc: StaffItemDoc): StaffItemShopState {
	if (doc.retiredAt) {
		return "retired";
	}
	return typeof doc.price === "number" && doc.price > 0 ? "shop" : "hidden";
}

const legacyIdOf = (doc: StaffItemDoc): number | null =>
	typeof doc.legacyId === "number" ? doc.legacyId : null;

export function toStaffItemRecord(doc: StaffItemDoc): StaffItemRecord {
	const values = valuesOf(doc);
	return {
		createdAt: iso(doc.createdAt),
		group: itemKindGroupOf(values.type, values.function),
		id: String(doc._id),
		imageUrl: itemImageUrl(values.image),
		kind: itemKindOf(values.type, values.function),
		legacyId: legacyIdOf(doc),
		retiredAt: iso(doc.retiredAt),
		searchName: doc.searchName ?? "",
		sold: Math.trunc(doc.sold ?? 0),
		state: shopStateOf(doc),
		updatedAt: iso(doc.updatedAt),
		values,
	};
}

export function toStaffItemRow(
	doc: StaffItemDoc,
	counts: { listed: number; owned: number }
): StaffItemRow {
	const values = valuesOf(doc);
	return {
		createdAt: iso(doc.createdAt),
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
		retiredAt: iso(doc.retiredAt),
		sale: values.sale,
		salePrice: staffItemSalePrice(values.price, values.sale),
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
		at: iso(doc.createdAt) ?? "",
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
