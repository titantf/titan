// Zod shapes of the screenshot submission routes (`/api/gallery/submissions`):
// the server validates and documents with them, the site and the tests read
// their types. Limits, paths and codes are in ./gallery-submissions.
import { z } from "zod";

import { GALLERY_KEY_RE, galleryStoredSetSchema } from "./gallery";
import {
	GALLERY_SUBMISSION_FIELDS as FIELDS,
	GALLERY_BAN_REASON_MAX,
	GALLERY_FIRST_YEAR,
	GALLERY_PLACES,
	GALLERY_REJECT_NOTE_MAX,
	GALLERY_REJECT_REASON_IDS,
	GALLERY_SUBMISSION_STATUSES,
	galleryLastYear,
	GALLERY_SUBMISSION_LIMITS as LIMITS,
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

const YEAR_MESSAGE = "Pick the year it was taken";
const FOUR_DIGITS = /^\d{4}$/;

const isPostYear = (year: number) =>
	year >= GALLERY_FIRST_YEAR && year <= galleryLastYear();

const yearNumber = z.number().int().refine(isPostYear, YEAR_MESSAGE);

/** A form field: one year. The same field twice arrives as a list: refused. */
const yearField = z
	.string({ message: YEAR_MESSAGE })
	.regex(FOUR_DIGITS, YEAR_MESSAGE)
	.transform(Number)
	.refine(isPostYear, YEAR_MESSAGE);

export const gallerySubmissionStatusSchema = z.enum(
	GALLERY_SUBMISSION_STATUSES
);
export const galleryRejectReasonSchema = z.enum(GALLERY_REJECT_REASON_IDS);
export const galleryPlaceSchema = z.enum(GALLERY_PLACES);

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
	[FIELDS.place]: galleryPlaceSchema.default("wall"),
	[FIELDS.showName]: z
		.enum(["true", "false"])
		.optional()
		.transform((value) => value !== "false"),
	[FIELDS.year]: yearField,
});

/** Set on a video: `imageUrl` is then its still. */
export const gallerySubmissionVideoSchema = z.object({
	bytes: z.number().int(),
	/** Its length, when the file says it. */
	seconds: z.number().int().optional(),
	/** Same-site address of the video (uploader and staff only). */
	url: z.string(),
});

/** One submission as its uploader sees it. */
export const gallerySubmissionSchema = z.object({
	caption: z.string().nullable(),
	createdAt: iso,
	decidedAt: iso.nullable(),
	/**
	 * Its picture's id while it is public (`GET /api/gallery/weare` or `/maps`).
	 */
	galleryKey: z.string().nullable(),
	height: z.number().int(),
	id: z.string(),
	/** Same-site address of the picture (uploader and staff only). */
	imageUrl: z.string(),
	map: z.string().nullable(),
	/** Where it goes: the We Are Titan wall or the gallery of `map`. */
	place: galleryPlaceSchema,
	/** Why it was turned down: the preset's words, then the staff note. */
	rejectReason: z.string().nullable(),
	/** The wall names the player under the picture. */
	showName: z.boolean(),
	status: gallerySubmissionStatusSchema,
	/** Accepted, and later taken down by staff: it is not public anymore. */
	takenDown: z.boolean(),
	video: gallerySubmissionVideoSchema.optional(),
	width: z.number().int(),
	/** The year it was taken, as the player (or staff) tagged it. */
	year: z.number().int(),
});
export type GallerySubmission = z.infer<typeof gallerySubmissionSchema>;

export const gallerySubmissionLimitsSchema = z.object({
	minHeight: z.number().int(),
	minWidth: z.number().int(),
	perDay: z.number().int(),
	uploadBytes: z.number().int(),
});

/** GET /status: what the page needs before anyone signs in. */
export const gallerySubmissionsOpenSchema = z.object({
	limits: gallerySubmissionLimitsSchema,
	/** False while the server has no storage for submissions. */
	open: z.boolean(),
	/** Whether the wall takes videos too (./gallery-videos). */
	videos: z.boolean(),
});
export type GallerySubmissionsOpen = z.infer<
	typeof gallerySubmissionsOpenSchema
>;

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
	/** Whether the wall takes videos too. */
	videos: z.boolean(),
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

/** POST /admin/:id/accept: staff may fix the caption, map and year first. */
export const galleryAcceptBodySchema = z.object({
	caption: optionalText(LIMITS.captionMax).nullable(),
	map: optionalMap.nullable(),
	/** Absent keeps what the player chose; false leaves their name off. */
	showName: z.boolean().optional(),
	/** Absent keeps the player's year. */
	year: yearNumber.optional(),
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

/** DELETE /:id: the player's own submission and its kept file are gone. */
export const galleryDeleteResultSchema = z.object({ deleted: z.literal(true) });

export const gallerySubmissionIdParamSchema = z.object({ id: objectId });
export const galleryBanParamSchema = z.object({ userId: objectId });

/** A picture in a map's gallery: its id in `GET /api/gallery/maps`. */
export const galleryPictureKeyParamSchema = z.object({
	key: z.string().regex(GALLERY_KEY_RE, "Invalid picture"),
});

/** Any picture the site shows, by its set and key (#2062). */
export const galleryPictureParamSchema = galleryPictureKeyParamSchema.extend({
	set: galleryStoredSetSchema,
});

/** POST /admin/pictures/:set/:key/take-down: the site does not show it now. */
export const galleryPictureTakeDownSchema = z.object({
	takenDown: z.literal(true),
});

/** PUT and DELETE /admin/map-pictures/:key/thumbnail. */
export const galleryThumbnailResultSchema = z.object({
	/** The picture. */
	id: z.string(),
	map: z.string(),
	/** It is its map's thumbnail now. */
	thumbnail: z.boolean(),
});
export type GalleryThumbnailResult = z.infer<
	typeof galleryThumbnailResultSchema
>;
