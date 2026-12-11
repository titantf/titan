// Request and response schemas of /api/secret-santa. The response types the
// clients read are in @hype/contracts/secret-santa; handlers are typed against
// them, and these schemas document the same shapes in the OpenAPI document.
import { staffReasonSchema } from "@hype/contracts/admin";
import { isoDateTimeSchema } from "@hype/contracts/dates";
import {
	SANTA_CARD_MAX,
	SANTA_CHAT_MAX,
	SANTA_GIFT_MAX_ITEMS,
	SANTA_LIKES_MAX,
	SANTA_PAPERS,
	SANTA_REPORT_MAX,
	SANTA_SCHEDULE_KEYS,
	SANTA_STAGES,
	SANTA_WISH_MAX,
} from "@hype/contracts/secret-santa";
import { z } from "zod";

import { objectId } from "../../lib/http";
import { SANTA_MIN_ITEM_VALUE_CAP } from "../../services/secret-santa/common";

/* -------------------------------- requests -------------------------------- */

export const entryBody = z.object({
	likes: z
		.array(
			z.object({
				kind: z.enum(["category", "item"]),
				value: z.string().trim().min(1).max(64),
			})
		)
		.max(SANTA_LIKES_MAX)
		.default([]),
	wish: z.string().max(SANTA_WISH_MAX).default(""),
});

export const giftBody = z.object({
	card: z.string().max(SANTA_CARD_MAX).default(""),
	items: z.array(objectId).min(1).max(SANTA_GIFT_MAX_ITEMS),
	paper: z.enum(SANTA_PAPERS),
});

export const messageBody = z.object({
	text: z.string().trim().min(1).max(SANTA_CHAT_MAX),
});

export const messagesQuery = z.object({ after: objectId.optional() });

export const reportBody = z.object({
	reason: z.string().trim().min(3).max(SANTA_REPORT_MAX),
});

export const idParam = z.object({ id: objectId });

const scheduleTimes = {
	confirmClosesAt: isoDateTimeSchema.optional(),
	deliverAt: isoDateTimeSchema.optional(),
	finalAt: isoDateTimeSchema.optional(),
	giftDeadlineAt: isoDateTimeSchema.optional(),
	opensAt: isoDateTimeSchema.optional(),
	signupClosesAt: isoDateTimeSchema.optional(),
	signupOpensAt: isoDateTimeSchema.optional(),
};

/** PATCH /admin/schedule { reason, <any stage time>? }. */
export const scheduleBody = staffReasonSchema.extend(scheduleTimes);

/** POST /admin/events { year, reason, <any stage time>? }. */
export const createEventBody = staffReasonSchema.extend({
	...scheduleTimes,
	year: z.number().int().min(2026).max(2100),
});

export const minimumBody = staffReasonSchema.extend({
	minItemValueCents: z.number().int().min(0).max(SANTA_MIN_ITEM_VALUE_CAP),
});

/* -------------------------------- responses ------------------------------- */

const stage = z.enum(SANTA_STAGES);
const paper = z.enum(SANTA_PAPERS);
const scheduleKey = z.enum(SANTA_SCHEDULE_KEYS);

const schedule = z.object({
	confirmClosesAt: z.string(),
	deliverAt: z.string(),
	finalAt: z.string(),
	giftDeadlineAt: z.string(),
	opensAt: z.string(),
	signupClosesAt: z.string(),
	signupOpensAt: z.string(),
});

const eventView = z.object({
	cancelReason: z.string().nullable(),
	id: z.string(),
	joinedCount: z.number(),
	matched: z.boolean(),
	minItemValueCents: z.number(),
	relinked: z.boolean(),
	schedule,
	stage,
	year: z.number(),
});

const like = z.object({
	image: z.string().nullable(),
	kind: z.enum(["category", "item"]),
	label: z.string(),
	quality: z.string().nullable(),
	value: z.string(),
});

const person = z.object({
	avatar: z.string(),
	name: z.string(),
	profileHref: z.string().nullable(),
});

const parcelItem = z.object({
	id: z.string(),
	image: z.string(),
	itemId: z.string(),
	name: z.string(),
	quality: z.string(),
	type: z.string(),
	valueCents: z.number(),
});

const threadRole = z.enum(["santa", "recipient"]);
const threadRef = z.object({
	closed: z.boolean(),
	counterpart: z.string(),
	id: z.string(),
	role: threadRole,
});

const viewer = z.object({
	banUntil: z.string().nullable(),
	eligibility: z.object({
		eligible: z.boolean(),
		missing: z.array(
			z.object({
				code: z.enum(["LEVEL", "HOURS", "BANNED", "GRINCH_BAN", "NO_PROFILE"]),
				have: z.number().optional(),
				need: z.number().optional(),
				until: z.string().optional(),
			})
		),
	}),
	entry: z
		.object({
			confirmedAt: z.string().nullable(),
			likes: z.array(like),
			rematched: z.boolean(),
			state: z.enum([
				"joined",
				"confirmed",
				"dropped",
				"matched",
				"grinch",
				"solo",
			]),
			wish: z.string(),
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
			canChange: z.boolean(),
			canUnwrap: z.boolean(),
			card: z.string(),
			id: z.string(),
			items: z.array(parcelItem),
			openedAt: z.string().nullable(),
			paper,
			returnedReason: z.string().nullable(),
			state: z.enum(["wrapped", "opened", "returned"]),
			wrappedAt: z.string(),
		})
		.nullable(),
	recipient: person
		.extend({ likes: z.array(like), wish: z.string() })
		.nullable(),
	staff: z.boolean(),
	threads: z.array(threadRef),
});

export const stateSchema = z.object({
	event: eventView.nullable(),
	now: z.string(),
	viewer: viewer.nullable(),
});

export const bandSchema = z.object({
	band: z
		.object({ at: z.string().nullable(), stage, text: z.string() })
		.nullable(),
});

export const giftableSchema = z.object({
	items: z.array(parcelItem),
	limit: z.number(),
	page: z.number(),
	pages: z.number(),
	total: z.number(),
});

const message = z.object({
	createdAt: z.string(),
	from: threadRole,
	id: z.string(),
	mine: z.boolean(),
	text: z.string(),
});

export const threadSchema = threadRef.extend({ items: z.array(message) });
export const postedSchema = z.object({ message });
export const reportedSchema = z.object({ number: z.number() });
export const okSchema = z.object({ ok: z.literal(true) });

export const overviewSchema = z.object({
	editable: z.array(scheduleKey),
	event: eventView.nullable(),
	numbers: z
		.object({
			confirmed: z.number(),
			dropped: z.number(),
			grinches: z.number(),
			joined: z.number(),
			matched: z.number(),
			opened: z.number(),
			returned: z.number(),
			wrapped: z.number(),
		})
		.nullable(),
	seed: z.string().nullable(),
});

export const grinchesSchema = z.object({
	items: z.array(
		z.object({
			id: z.string(),
			liftedAt: z.string().nullable(),
			liftReason: z.string().nullable(),
			name: z.string(),
			steamId: z.string(),
			until: z.string(),
			year: z.number(),
		})
	),
	limit: z.number(),
	page: z.number(),
	pages: z.number(),
	total: z.number(),
});

export const staffThreadSchema = z.object({
	closed: z.boolean(),
	id: z.string(),
	items: z.array(
		z.object({
			author: z.string(),
			createdAt: z.string(),
			from: threadRole,
			id: z.string(),
			text: z.string(),
		})
	),
	recipient: z.string(),
	reportedAt: z.string().nullable(),
	santa: z.string(),
});

export const cancelledSchema = z.object({ returned: z.number() });
