// Request and response schemas of /api/birthday-gifts. The response types
// the clients read are in @hype/contracts/birthday-gifts; handlers are typed
// against them, and these schemas document the same shapes in the OpenAPI
// document.
import { staffReasonSchema } from "@hype/contracts/admin";
import {
	BIRTHDAY_GIFT_NOTE_MAX,
	BIRTHDAY_GIFT_RETURN_REASONS,
	BIRTHDAY_GIFT_STATES,
	BIRTHDAY_GIFTABLE_MAX,
	BIRTHDAY_GIFTABLE_PAGE,
	BIRTHDAY_WRAPS,
	DEFAULT_BIRTHDAY_WRAP,
} from "@hype/contracts/birthday-gifts";
import { itemCopySchema } from "@hype/contracts/item-copy";
import { ITEM_IDS_MAX } from "@hype/contracts/market-limits";
import { steamId64Schema } from "@hype/contracts/tf2-trading/steam";
import { cursorQuerySchema, pageQuerySchema } from "@hype/db/lib/pagination";
import { z } from "zod";

import { objectId } from "../../lib/http";

/* -------------------------------- requests -------------------------------- */

/** POST / : inventory items only (no currency). */
export const sendBody = z.object({
	/** The service refuses more than BIRTHDAY_GIFT_MAX_ITEMS, by name. */
	items: z.array(objectId).min(1).max(ITEM_IDS_MAX),
	note: z
		.string()
		.max(BIRTHDAY_GIFT_NOTE_MAX * 2)
		.default(""),
	/** Keep this gift off the drops feed (#1061). */
	offFeed: z.boolean().default(false),
	to: steamId64Schema,
	wrap: z.enum(BIRTHDAY_WRAPS).default(DEFAULT_BIRTHDAY_WRAP),
});

export const idParam = z.object({ id: objectId });

/** GET /giftable: a page of BIRTHDAY_GIFTABLE_PAGE copies by default. */
export const giftableQuery = pageQuerySchema.extend({
	limit: z.coerce
		.number()
		.int()
		.min(1)
		.max(BIRTHDAY_GIFTABLE_MAX)
		.default(BIRTHDAY_GIFTABLE_PAGE),
});

export const staffLogQuery = cursorQuerySchema.extend({
	state: z.enum(BIRTHDAY_GIFT_STATES).optional(),
});

export const staffReturnBody = staffReasonSchema;

/* -------------------------------- responses ------------------------------- */

const person = z.object({
	avatar: z.string(),
	name: z.string(),
	steamId: z.string(),
});

const item = z.object({
	...itemCopySchema.shape,
	id: z.string(),
	image: z.string(),
	itemId: z.string(),
	name: z.string(),
	quality: z.string(),
	type: z.string(),
});

const contents = z.object({ items: z.array(item) });

const gift = z.object({
	contents: contents.nullable(),
	createdAt: z.string(),
	from: person,
	id: z.string(),
	note: z.string(),
	openedAt: z.string().nullable(),
	returnedAt: z.string().nullable(),
	state: z.enum(BIRTHDAY_GIFT_STATES),
	to: person,
	wrap: z.enum(BIRTHDAY_WRAPS),
});

export const giftResultSchema = z.object({ gift });

export const giftListSchema = z.object({
	items: z.array(gift),
	nextCursor: z.string().nullable(),
});

export const staffLogSchema = z.object({
	items: z.array(
		gift.extend({
			returnedReason: z.enum(BIRTHDAY_GIFT_RETURN_REASONS).nullable(),
		})
	),
	nextCursor: z.string().nullable(),
});

export const friendListSchema = z.object({
	items: z.array(
		person.extend({
			birthday: z.object({ day: z.number(), month: z.number() }),
			birthdayToday: z.boolean(),
			canSend: z.boolean(),
			daysLeft: z.number(),
			nameColor: z.string().nullable(),
			sent: z.boolean(),
		})
	),
});

export const giftableSchema = z.object({
	items: z.array(item.extend({ blocked: z.string().nullable() })),
	limit: z.number(),
	page: z.number(),
	pages: z.number(),
	total: z.number(),
});

export const okSchema = z.object({ ok: z.literal(true) });
