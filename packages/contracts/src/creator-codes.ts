// Creator codes (#538): a player names a creator once, then buys in the shop
// as usual, and the creator gets a part of each sale as credits. Staff make
// the codes and set the percent and the month limit. Credits are cents.
import { z } from "zod";

import { staffReasonSchema } from "./admin";
import {
	CREATOR_CODE_MAX_MONTH_CENTS,
	CREATOR_CODE_MAX_PERCENT,
	CREATOR_CODE_RE,
} from "./creator-code-limits";

const codeText = z
	.string()
	.trim()
	.regex(CREATOR_CODE_RE, "Use 3 to 24 letters, digits, - or _");
const percent = z.number().int().min(1).max(CREATOR_CODE_MAX_PERCENT);
const monthMaxCents = z.number().int().min(1).max(CREATOR_CODE_MAX_MONTH_CENTS);

const creatorSchema = z.object({
	avatar: z.string(),
	name: z.string(),
	steamId: z.string(),
});

/** PUT /api/commerce/creator-code: whose code my purchases count for. */
export const creatorCodeSetSchema = z.object({
	/** null = nobody. */
	code: z.string().trim().min(1).max(64).nullable(),
});

/** GET and PUT /api/commerce/creator-code. */
export const myCreatorCodeSchema = z.object({
	/** The caller's own code; null when they have none. */
	mine: z
		.object({
			active: z.boolean(),
			code: z.string(),
			/** Credits it paid in all. */
			earnedCents: z.number().int(),
			/** Credits it paid this month (UTC). */
			monthCents: z.number().int(),
			monthMaxCents: z.number().int(),
			percent: z.number().int(),
			sales: z.number().int(),
			/** Credits of sales that are not paid out yet. */
			waitingCents: z.number().int(),
		})
		.nullable(),
	/** The creator the caller's purchases count for. */
	supported: z
		.object({
			/** False while staff have the code switched off: nothing counts. */
			active: z.boolean(),
			code: z.string(),
			creator: creatorSchema,
		})
		.nullable(),
});
export type MyCreatorCode = z.infer<typeof myCreatorCodeSchema>;

/** One code in the staff list. */
export const adminCreatorCodeSchema = z.object({
	code: z.string(),
	createdAt: z.string().nullable(),
	creator: creatorSchema.extend({ id: z.string() }),
	disabledAt: z.string().nullable(),
	earnedCents: z.number().int(),
	id: z.string(),
	monthCents: z.number().int(),
	monthMaxCents: z.number().int(),
	percent: z.number().int(),
	sales: z.number().int(),
	/** Players whose purchases count for it. */
	supporters: z.number().int(),
	waitingCents: z.number().int(),
});
export type AdminCreatorCode = z.infer<typeof adminCreatorCodeSchema>;

/** GET /api/commerce/admin/creator-codes. */
export const adminCreatorCodesSchema = z.object({
	items: z.array(adminCreatorCodeSchema),
	limit: z.number().int(),
	page: z.number().int(),
	pages: z.number().int(),
	total: z.number().int(),
});

export const creatorCodeListQuerySchema = z.object({
	limit: z.coerce.number().int().min(1).max(100).default(25),
	page: z.coerce.number().int().min(1).max(10_000).default(1),
	/** Start of the code. */
	q: z.string().trim().max(64).default(""),
});

/** POST /api/commerce/admin/creator-codes (root). */
export const creatorCodeCreateSchema = z.object({
	code: codeText,
	monthMaxCents,
	percent,
	steamId: z.string().trim().min(1).max(64),
});
export type CreatorCodeCreate = z.infer<typeof creatorCodeCreateSchema>;

/** PATCH /api/commerce/admin/creator-codes/:id (root): only what changes. */
export const creatorCodeEditSchema = staffReasonSchema.extend({
	monthMaxCents: monthMaxCents.optional(),
	percent: percent.optional(),
});
export type CreatorCodeEdit = z.infer<typeof creatorCodeEditSchema>;

/** PUT /api/commerce/admin/creator-codes/:id/disabled (admin). */
export const creatorCodeDisabledSchema = staffReasonSchema.extend({
	disabled: z.boolean(),
});
