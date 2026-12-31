// Request and response schemas of the staff Items routes. The request body of
// a save is built from the field registry (@hype/contracts/staff-item-registry):
// a field added there is accepted here without another edit. Bodies are
// strict: a key that is not a registry field or a known flag is refused, so
// `sold`, `retiredAt`, `searchName` or `legacyId` can never be written.
import { normalizeItemDescription } from "@hype/contracts/item-description";
import { ITEM_KIND_GROUPS } from "@hype/contracts/staff-item-kinds";
import {
	STAFF_ITEM_FIELD_KEYS,
	STAFF_ITEM_FIELDS,
	type StaffItemFieldDef,
} from "@hype/contracts/staff-item-registry";
import {
	STAFF_ITEM_BULK_ACTIONS,
	STAFF_ITEM_BULK_MAX,
	STAFF_ITEM_CHANGE_ACTIONS,
	STAFF_ITEM_SORTS,
	STAFF_ITEM_STATES,
} from "@hype/contracts/staff-items";
import { pageQuerySchema } from "@hype/db/lib/pagination";
import { z } from "zod";

import { objectId } from "../../lib/http";

const SALE_STEPS = 10_000;
const roundSale = (sale: number) => Math.round(sale * SALE_STEPS) / SALE_STEPS;

/** `request`: also normalise the value (responses are documentation only). */
function fieldSchema(field: StaffItemFieldDef, request: boolean): z.ZodType {
	switch (field.type) {
		case "flag":
			return z.boolean();
		case "integer":
		case "cents":
		case "date":
			return z.number().int().min(0).max(field.max);
		case "fraction": {
			const fraction = z.number().min(0).max(field.max);
			return request ? fraction.transform(roundSale) : fraction;
		}
		case "longText":
			// Line breaks stored once as LF (#1257): CRLF from a Windows
			// textarea or an escaped `\n` must not count twice against the
			// limit, nor make an unchanged text read as an edit.
			return request
				? z
						.string()
						.max(field.max * 2)
						.transform(normalizeItemDescription)
						.pipe(z.string().max(field.max))
				: z.string().max(field.max);
		default:
			return z.string().trim().max(field.max);
	}
}

const valueShape = Object.fromEntries(
	STAFF_ITEM_FIELDS.map((field) => [
		field.key,
		fieldSchema(field, true).optional(),
	])
);

const reason = z.string().trim().max(500);

/** The kind picker's choice; the server writes the function string from it. */
const functionSpecSchema = z
	.object({
		amount: z.number().int().min(1).max(100_000_000).optional(),
		blu: z.string().trim().max(7).optional(),
		color: z.string().trim().max(7).optional(),
		kind: z.string().trim().min(1).max(32),
		name: z.string().trim().max(128).optional(),
		red: z.string().trim().max(7).optional(),
		seconds: z.number().min(0).max(9999).optional(),
	})
	.strict();

const confirmations = {
	confirmFree: z.boolean().optional(),
	confirmOwned: z.boolean().optional(),
};

/**
 * What the editor had loaded, compared with what is stored and never written:
 * a legacy value outside today's limits is fine here.
 */
const seenSchema = z
	.object(
		Object.fromEntries(
			STAFF_ITEM_FIELD_KEYS.map((key) => [
				key,
				z.union([z.boolean(), z.number(), z.string().max(20_000)]).optional(),
			])
		)
	)
	.strict();

/** PATCH /items/:id */
export const updateSchema = z
	.object({
		...valueShape,
		...confirmations,
		functionSpec: functionSpecSchema.optional(),
		reason: reason.optional(),
		seen: seenSchema.optional(),
	})
	.strict();

/** POST /items */
export const createSchema = z
	.object({
		...valueShape,
		...confirmations,
		functionSpec: functionSpecSchema.optional(),
		reason: reason.optional(),
		submissionId: objectId.optional(),
	})
	.strict();

/** POST /items/:id/changes/:changeId/revert */
export const revertSchema = z
	.object({ ...confirmations, reason: reason.min(3) })
	.strict();

export const bulkSchema = z
	.object({
		action: z.enum(STAFF_ITEM_BULK_ACTIONS),
		ids: z.array(objectId).min(1).max(STAFF_ITEM_BULK_MAX),
		reason: reason.min(3),
		sale: z.number().gt(0).lt(1).transform(roundSale).optional(),
	})
	.strict();

export const listQuery = pageQuerySchema.extend({
	/** cosmetic, sound, consumable, chest, currency, other. */
	kind: z.enum(ITEM_KIND_GROUPS).optional(),
	limit: z.coerce.number().int().min(1).max(100).default(50),
	/** Name, "QUALITY NAME", an item id or a legacy id. */
	q: z.string().trim().max(64).optional(),
	quality: z.string().trim().max(16).optional(),
	/** Loadout slot id; 0 for items without a slot. */
	slot: z.coerce.number().int().min(0).max(59).optional(),
	sort: z.enum(STAFF_ITEM_SORTS).default("name"),
	state: z.enum(STAFF_ITEM_STATES).optional(),
	type: z.string().trim().max(48).optional(),
});

export const submissionsQuery = z.object({
	q: z.string().trim().max(64).optional(),
});

/* -------------------------------- responses ------------------------------- */

const count = z.number().int().min(0);
const isoDate = z.string().nullable();
const scalar = z.union([z.boolean(), z.number(), z.string()]);

const valuesSchema = z.object(
	Object.fromEntries(
		STAFF_ITEM_FIELDS.map((field) => [field.key, fieldSchema(field, false)])
	)
);

const shopState = z.enum(["shop", "hidden", "retired"]);

export const recordSchema = z.object({
	createdAt: isoDate,
	group: z.enum(ITEM_KIND_GROUPS),
	id: z.string(),
	imageUrl: z.string(),
	kind: z.string(),
	legacyId: z.number().int().nullable(),
	retiredAt: isoDate,
	searchName: z.string(),
	sold: count,
	state: shopState,
	updatedAt: isoDate,
	values: valuesSchema,
});

const rowSchema = z.object({
	createdAt: isoDate,
	currency: z.string(),
	currencyPrice: count.describe("In gems; `price` is 0 then"),
	featured: z.boolean(),
	function: z.string(),
	group: z.enum(ITEM_KIND_GROUPS),
	id: z.string(),
	image: z.string(),
	isGiftable: z.boolean(),
	isMarketable: z.boolean(),
	isTradable: z.boolean(),
	kind: z.string(),
	legacyId: z.number().int().nullable(),
	listed: count.describe("Active market listings"),
	name: z.string(),
	owned: count.describe("Copies in players' backpacks"),
	price: z.number().int(),
	quality: z.string(),
	retiredAt: isoDate,
	sale: z.number(),
	salePrice: z.number().int(),
	sold: count,
	state: shopState,
	type: z.string(),
});

export const pageSchema = z.object({
	counts: z.object({ quality: z.record(z.string(), count) }),
	items: z.array(rowSchema),
	limit: z.number().int(),
	page: z.number().int(),
	pages: z.number().int(),
	stats: z.object({
		retired: count,
		rewards: count,
		shop: count,
		total: count,
	}),
	total: count,
});

const fieldChange = z.object({
	after: scalar,
	before: scalar,
	field: z.string(),
});

const changeSchema = z.object({
	action: z.enum(STAFF_ITEM_CHANGE_ACTIONS),
	actor: z.object({ id: z.string(), name: z.string() }),
	at: z.string(),
	changes: z.array(fieldChange.extend({ label: z.string() })),
	id: z.string(),
	ownedCopies: count,
	ownedPlayers: count,
	reason: z.string(),
	revertOf: z.string().nullable(),
	submissionId: z.string().nullable(),
});

export const detailSchema = z.object({
	facts: z.object({
		heldCopies: count,
		listed: count,
		lowestListing: z.number().int().nullable(),
		ownedCopies: count,
		ownedPlayers: count,
		rewards: z.array(
			z.object({ detail: z.string(), label: z.string(), source: z.string() })
		),
		sold: count,
	}),
	history: z.array(changeSchema),
	item: recordSchema,
});

export const metaSchema = z.object({
	chests: z.array(z.string()),
	consumables: z.array(z.string()),
	limits: z.object({
		expMax: z.number().int(),
		giftMaxDollars: z.number().int(),
		priceMax: z.number().int(),
	}),
	qualities: z.array(z.string()),
	slots: z.array(
		z.object({
			category: z.string(),
			label: z.string(),
			slot: z.number().int(),
		})
	),
	specials: z.array(z.object({ label: z.string(), value: z.string() })),
	typeSlots: z.record(z.string(), z.array(z.number().int())),
	types: z.array(z.string()),
});

export const saveResultSchema = z.object({
	changes: z.array(fieldChange),
	item: recordSchema,
	submission: z.object({ id: z.string() }).optional(),
});

export const itemResultSchema = z.object({ item: recordSchema });

export const bulkResultSchema = z.object({
	changed: z.array(z.object({ id: z.string(), name: z.string() })),
	skipped: z.array(
		z.object({ id: z.string(), name: z.string(), why: z.string() })
	),
});

const submissionRef = z.object({
	author: z.string(),
	id: z.string(),
	result: z.string(),
	title: z.string(),
	usedByItemId: z.string().nullable(),
});

export const draftSchema = z.object({
	notes: z.array(z.string()),
	submission: submissionRef,
	values: valuesSchema,
});

export const submissionListSchema = z.object({
	items: z.array(
		submissionRef.extend({
			createdAt: isoDate,
			image: z.string(),
			itemName: z.string(),
			itemRarity: z.string(),
			itemType: z.string(),
		})
	),
});
