// Zod shapes of the screenshot submission routes (`/api/gallery/submissions`):
// the server validates and documents with them, the site and the tests read
// their types. Limits, paths and codes are in ./gallery-submissions.
import { z } from "zod";

import {
	GALLERY_BAN_REASON_MAX,
	GALLERY_REJECT_NOTE_MAX,
	GALLERY_REJECT_REASON_IDS,
	GALLERY_SUBMISSION_FIELDS as FIELDS,
	GALLERY_SUBMISSION_LIMITS as LIMITS,
	GALLERY_SUBMISSION_STATUSES,
} from "./gallery-submissions";
import { MAP_NAME_RE } from "./maps-limits";

const iso = z.string().describe("ISO 8601 time (UTC)");
const objectId = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid id");

/** Empty text is "none"; anything else trimmed and kept to `max`. */
const optionalText = (max: number) =>
	z
		.string()
		.max(max * 2)
		.optional()
		.transform((text) => text?.trim().slice(0, max) || undefined);

/** A BSP name or nothing (the form sends "" for no map). */
const optionalMap = z
	.string()
	.trim()
	.max(100)
	.optional()
	.transform((name) => name || undefined)
	.refine((name) => name === undefined || MAP_NAME_RE.test(name), {
		message: "Pick a map from the list",
	});

export const gallerySubmissionStatusSchema = z.enum(
	GALLERY_SUBMISSION_STATUSES
);
export const galleryRejectReasonSchema = z.enum(GALLERY_REJECT_REASON_IDS);

/** POST body (multipart). */
export const gallerySubmitFormSchema = z.object({
	[FIELDS.caption]: optionalText(LIMITS.captionMax),
	[FIELDS.file]: z.instanceof(File, {
		message: `Send the screenshot as the file field "${FIELDS.file}"`,
	}),
	[FIELDS.map]: optionalMap,
	[FIELDS.own]: z.enum(["true", "on"], {
		message: "Confirm that you took this screenshot yourself",
	}),
});

/** One submission as its uploader sees it. */
export const gallerySubmissionSchema = z.object({
	caption: z.string().nullable(),
	createdAt: iso,
	decidedAt: iso.nullable(),
	/** The picture on the wall once accepted (`GET /api/gallery/weare` id). */
	galleryKey: z.string().nullable(),
	height: z.number().int(),
	id: z.string(),
	/** Same-site address of the picture (uploader and staff only). */
	imageUrl: z.string(),
	map: z.string().nullable(),
	/** Why it was turned down: the preset's words, then the staff note. */
	rejectReason: z.string().nullable(),
	status: gallerySubmissionStatusSchema,
	width: z.number().int(),
});
export type GallerySubmission = z.infer<typeof gallerySubmissionSchema>;

export const gallerySubmissionLimitsSchema = z.object({
	minHeight: z.number().int(),
	minWidth: z.number().int(),
	perDay: z.number().int(),
	uploadBytes: z.number().int(),
});

/** GET /mine. */
export const galleryMySubmissionsSchema = z.object({
	/** Set when staff stopped this player from submitting. */
	ban: z.object({ reason: z.string() }).nullable(),
	items: z.array(gallerySubmissionSchema),
	limits: gallerySubmissionLimitsSchema,
	/** False while the server has no storage for submissions. */
	open: z.boolean(),
	/** Sent in today (UTC), counted against `limits.perDay`. */
	usedToday: z.number().int(),
});
export type GalleryMySubmissions = z.infer<typeof galleryMySubmissionsSchema>;

const personSchema = z.object({
	avatar: z.string(),
	id: z.string(),
	name: z.string(),
	steamId: z.string(),
});

/** One row of the staff queue. */
export const galleryAdminSubmissionSchema = gallerySubmissionSchema.extend({
	bytes: z.number().int(),
	decidedBy: personSchema.nullable(),
	fileName: z.string(),
	uploader: personSchema.extend({
		/** Staff stopped them from submitting. */
		banned: z.boolean(),
		/** Their submissions so far, by status. */
		history: z.object({
			accepted: z.number().int(),
			pending: z.number().int(),
			rejected: z.number().int(),
		}),
	}),
});
export type GalleryAdminSubmission = z.infer<
	typeof galleryAdminSubmissionSchema
>;

export const galleryAdminQuerySchema = z.object({
	cursor: z
		.string()
		.max(64)
		.regex(/^[0-9a-z]+_[0-9a-f]{24}$/)
		.optional(),
	status: gallerySubmissionStatusSchema.default("pending"),
	/** One player's submissions (the "history" link). */
	userId: objectId.optional(),
});
export type GalleryAdminQuery = z.infer<typeof galleryAdminQuerySchema>;

export const galleryAdminPageSchema = z.object({
	items: z.array(galleryAdminSubmissionSchema),
	nextCursor: z.string().nullable(),
	/** Waiting for a decision, all players. */
	pending: z.number().int(),
});
export type GalleryAdminPage = z.infer<typeof galleryAdminPageSchema>;

/** POST /admin/:id/accept: staff may fix the caption and map first. */
export const galleryAcceptBodySchema = z.object({
	caption: optionalText(LIMITS.captionMax).nullable(),
	map: optionalMap.nullable(),
});
export type GalleryAcceptBody = z.input<typeof galleryAcceptBodySchema>;

/** POST /admin/:id/reject: a preset reason; "other" needs the note. */
export const galleryRejectBodySchema = z
	.object({
		note: optionalText(GALLERY_REJECT_NOTE_MAX),
		reason: galleryRejectReasonSchema,
	})
	.refine((body) => body.reason !== "other" || (body.note?.length ?? 0) >= 3, {
		message: "Say why in a few words",
		path: ["note"],
	});
export type GalleryRejectBody = z.input<typeof galleryRejectBodySchema>;

export const galleryDecisionSchema = z.object({
	submission: galleryAdminSubmissionSchema,
});
export type GalleryDecision = z.infer<typeof galleryDecisionSchema>;

export const galleryBanBodySchema = z.object({
	reason: z.string().trim().min(3).max(GALLERY_BAN_REASON_MAX),
});

export const galleryBanSchema = z.object({
	by: personSchema.nullable(),
	createdAt: iso,
	reason: z.string(),
	user: personSchema,
});
export type GalleryBan = z.infer<typeof galleryBanSchema>;

export const galleryBansSchema = z.object({ items: z.array(galleryBanSchema) });
export type GalleryBans = z.infer<typeof galleryBansSchema>;

export const galleryBanResultSchema = z.object({ banned: z.boolean() });

export const gallerySubmissionIdParamSchema = z.object({ id: objectId });
export const galleryBanParamSchema = z.object({ userId: objectId });
