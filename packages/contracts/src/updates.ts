/**
 * Updates hub: request and response shapes shared by the server (validation,
 * OpenAPI) and the web pages (types). Constants and labels are zod-free in
 * ./updates-limits.
 */
import { z } from "zod";

import {
	UPDATE_MEDIA_KINDS,
	UPDATE_REF_KINDS,
	UPDATE_SOURCE_KINDS,
	UPDATE_TYPES,
	UPDATES_PAGE_SIZE,
	UPDATES_QUERY_MAX,
} from "./updates-limits";

export * from "./updates-limits";

const iso = z.string().describe("ISO 8601 time (UTC)");

export const updateTypeSchema = z.enum(UPDATE_TYPES);
export const updateSourceKindSchema = z.enum(UPDATE_SOURCE_KINDS);
export const updateRefKindSchema = z.enum(UPDATE_REF_KINDS);

/** Where the entry came from, with the link to the original. */
export const updateSourceSchema = z.object({
	/** Id at the source (Steam announcement id, hype record id, page key). */
	id: z.string(),
	kind: updateSourceKindSchema,
	/** Absolute link to the original. */
	url: z.string(),
});
export type UpdateSource = z.infer<typeof updateSourceSchema>;

export const updateCoverSchema = z.object({
	alt: z.string(),
	url: z.string(),
});
export type UpdateCover = z.infer<typeof updateCoverSchema>;

/** A file the body uses, kept on the site's own storage by content hash. */
export const updateMediaSchema = z.object({
	kind: z.enum(UPDATE_MEDIA_KINDS),
	/** Where it was found (the Steam CDN). */
	originalUrl: z.string(),
	/** Our copy: /api/updates/media/<sha256>.<ext>. */
	url: z.string(),
});
export type UpdateMedia = z.infer<typeof updateMediaSchema>;

/** A video of the body. */
export const updateVideoSchema = z.object({
	/**
	 * False when the host refused embedding when the importer checked (YouTube
	 * and Vimeo say so); the page then shows a link card to the video instead.
	 */
	canEmbed: z.boolean(),
	/** Embed URL. */
	url: z.string(),
});
export type UpdateVideo = z.infer<typeof updateVideoSchema>;

/** An existing hype record the entry points at. */
export const updateRefSchema = z.object({
	id: z.string(),
	kind: updateRefKindSchema,
	/** Canonical page of the record. */
	path: z.string(),
	title: z.string(),
});
export type UpdateRef = z.infer<typeof updateRefSchema>;

/** One card on the hub. */
export const updateCardSchema = z.object({
	cover: updateCoverSchema.nullable(),
	date: iso,
	/**
	 * The page the card opens: a blog post's or patch note's own page, else
	 * /updates/<slug>.
	 */
	href: z.string(),
	id: z.string(),
	major: z.boolean(),
	slug: z.string(),
	source: z.object({ kind: updateSourceKindSchema }),
	summary: z.string(),
	title: z.string(),
	type: updateTypeSchema,
});
export type UpdateCard = z.infer<typeof updateCardSchema>;

/** A neighbour on the timeline (prev = older, next = newer). */
export const updateNeighbourSchema = z.object({
	date: iso,
	/** The page it opens (as on the card). */
	href: z.string(),
	slug: z.string(),
	title: z.string(),
	type: updateTypeSchema,
});
export type UpdateNeighbour = z.infer<typeof updateNeighbourSchema>;

/** The entry page. */
export const updateEntrySchema = updateCardSchema.extend({
	/**
	 * Display name of whoever posted it at the source (the Steam
	 * announcement byline); null when the source names nobody.
	 */
	author: z.string().nullable(),
	/**
	 * The body as sanitized HTML of the site's rich text format; null when
	 * `ref` is set (the page shows the referenced record instead).
	 */
	body: z
		.object({ format: z.literal("rich-text"), html: z.string() })
		.nullable(),
	/** The existing hype page when `ref` is set, else /updates/<slug>. */
	canonicalUrl: z.string(),
	editedAt: iso.nullable(),
	media: z.array(updateMediaSchema),
	next: updateNeighbourSchema.nullable(),
	prev: updateNeighbourSchema.nullable(),
	ref: updateRefSchema.nullable(),
	/** The referenced record's own content (rendered HTML), read live. */
	refHtml: z.string().nullable(),
	source: updateSourceSchema,
	/** Videos found in the body, in order. */
	videos: z.array(updateVideoSchema),
});
export type UpdateEntry = z.infer<typeof updateEntrySchema>;

/** GET /api/updates query. */
export const updatesQuerySchema = z.object({
	page: z.coerce.number().int().min(1).max(10_000).default(1),
	q: z.string().trim().max(UPDATES_QUERY_MAX).optional(),
	type: updateTypeSchema.optional(),
	year: z.coerce.number().int().min(2000).max(2100).optional(),
});
export type UpdatesQuery = z.infer<typeof updatesQuerySchema>;

export const updatesPageSchema = z.object({
	items: z.array(updateCardSchema),
	limit: z.number().int().describe(`Cards per page (${UPDATES_PAGE_SIZE})`),
	page: z.number().int(),
	pages: z.number().int(),
	total: z.number().int(),
});
export type UpdatesPage = z.infer<typeof updatesPageSchema>;

/** GET /api/updates/facets: only types and years that have entries. */
export const updatesFacetsSchema = z.object({
	types: z.array(z.object({ count: z.number().int(), type: updateTypeSchema })),
	years: z.array(z.object({ count: z.number().int(), year: z.number().int() })),
	/** Entries per type in each year: the hub scopes its year counts to the
	 * chosen type and its type counts to the chosen year from these. */
	typeYears: z.array(
		z.object({
			count: z.number().int(),
			type: updateTypeSchema,
			year: z.number().int(),
		})
	),
});
export type UpdatesFacets = z.infer<typeof updatesFacetsSchema>;

/**
 * GET /api/updates/sitemap: every entry's slug, its page (a blog post's or
 * patch note's own page, else /updates/<slug>) and last change.
 */
export const updatesSitemapSchema = z.object({
	items: z.array(
		z.object({ href: z.string(), lastModified: iso, slug: z.string() })
	),
});
export type UpdatesSitemap = z.infer<typeof updatesSitemapSchema>;
