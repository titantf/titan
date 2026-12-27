// Request and response schemas of /api/secret-santa. The response types the
// clients read are in @hype/contracts/secret-santa; handlers are typed against
// them, and these schemas document the same shapes in the OpenAPI document.
import { staffReasonSchema } from "@hype/contracts/admin";
import { isoDateTimeSchema } from "@hype/contracts/dates";
import { itemCopySchema } from "@hype/contracts/item-copy";
import { ITEM_IDS_MAX } from "@hype/contracts/market-limits";
import {
	SANTA_CARD_MAX,
	SANTA_PAPERS,
	SANTA_SCHEDULE_KEYS,
	SANTA_STAGES,
} from "@hype/contracts/secret-santa";
import { z } from "zod";

import { objectId } from "../../lib/http";
import { SANTA_MIN_ITEM_VALUE_CAP } from "../../services/secret-santa/common";

/* -------------------------------- requests -------------------------------- */

export const giftBody = z.object({
	card: z.string().max(SANTA_CARD_MAX).default(""),
	/** The service refuses more than SANTA_GIFT_MAX_ITEMS, by name. */
	items: z.array(objectId).min(1).max(ITEM_IDS_MAX),
	/** Keep this gift off the drops feed (#1061). */
	offFeed: z.boolean().default(false),
	paper: z.enum(SANTA_PAPERS),
});

const scheduleTimes = {
	deliverAt: isoDateTimeSchema.optional(),
	opensAt: isoDateTimeSchema.optional(),
	signupClosesAt: isoDateTimeSchema.optional(),
	signupOpensAt: isoDateTimeSchema.optional(),
};

/** PATCH /admin/schedule { reason, <any stage time>? }. */
export const scheduleBody = staffReasonSchema.extend(scheduleTimes);

export const minimumBody = staffReasonSchema.extend({
	minItemValueCents: z.number().int().min(0).max(SANTA_MIN_ITEM_VALUE_CAP),
});

/* -------------------------------- responses ------------------------------- */

const stage = z.enum(SANTA_STAGES);
const paper = z.enum(SANTA_PAPERS);
const scheduleKey = z.enum(SANTA_SCHEDULE_KEYS);

const schedule = z.object({
	deliverAt: z.string(),
	opensAt: z.string(),
	signupClosesAt: z.string(),
	signupOpensAt: z.string(),
});

const eventView = z.object({
	cancelReason: z.string().nullable(),
	id: z.string(),
	joinedCount: z.number(),
	minItemValueCents: z.number(),
	schedule,
	stage,
	year: z.number(),
});

const person = z.object({
	avatar: z.string(),
	name: z.string(),
	profileHref: z.string().nullable(),
});

const parcelItem = z.object({
	...itemCopySchema.shape,
	id: z.string(),
	image: z.string(),
	itemId: z.string(),
	name: z.string(),
	quality: z.string(),
	type: z.string(),
	valueCents: z.number(),
});

const viewer = z.object({
	entry: z
		.object({
			matchedAt: z.string().nullable(),
			state: z.enum(["waiting", "matched", "returned"]),
		})
		.nullable(),
	incoming: z
		.object({
			autoDelivered: z.boolean(),
			canOpen: z.boolean(),
			card: z.string().nullable(),
			id: z.string(),
			items: z.array(parcelItem).nullable(),
			openedAt: z.string().nullable(),
			paper,
			santa: person.nullable(),
			state: z.enum(["wrapped", "opened"]),
		})
		.nullable(),
	outgoing: z
		.object({
			autoDelivered: z.boolean().optional(),
			canChange: z.boolean(),
			canUnwrap: z.boolean(),
			card: z.string(),
			id: z.string(),
			items: z.array(parcelItem),
			offFeed: z.boolean().optional(),
			openedAt: z.string().nullable(),
			paper,
			returnedReason: z.string().nullable(),
			state: z.enum(["wrapped", "opened", "returned"]),
			wrappedAt: z.string(),
		})
		.nullable(),
	recipient: person.nullable(),
	staff: z.boolean(),
});

export const stateSchema = z.object({
	event: eventView.nullable(),
	now: z.string(),
	viewer: viewer.nullable(),
});

export const giftableSchema = z.object({
	items: z.array(
		parcelItem.extend({
			addedAt: z.string(),
			blocked: z.string().nullable(),
		})
	),
	total: z.number(),
});

export const okSchema = z.object({ ok: z.literal(true) });

export const overviewSchema = z.object({
	editable: z.array(scheduleKey),
	event: eventView.nullable(),
	numbers: z
		.object({
			matched: z.number(),
			opened: z.number(),
			returned: z.number(),
			waiting: z.number(),
			wrapped: z.number(),
		})
		.nullable(),
});

export const cancelledSchema = z.object({ returned: z.number() });
