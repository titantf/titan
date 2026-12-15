/**
 * The picture walls (titan.tf/weare and /history, the old weare.titan.tf and
 * history.titan.tf): request and response shapes shared by the server
 * (validation, OpenAPI), the web pages and the screenshot submissions.
 *
 * Files live in the public bucket behind https://media.titan.tf:
 * `gallery/<set>/<width>/<key>.webp` for every width of `GALLERY_WIDTHS`
 * and the untouched upload at `gallery/<set>/orig/<key>.<ext>`.
 */
import { z } from "zod";

export const GALLERY_SETS = ["weare", "history"] as const;
export type GallerySetId = (typeof GALLERY_SETS)[number];

/** Stored widths of every picture (WebP), smallest first. */
export const GALLERY_WIDTHS = [480, 960, 1600] as const;
export type GalleryWidth = (typeof GALLERY_WIDTHS)[number];

/** File types kept as the original (`gallery/<set>/orig/<key>.<ext>`). */
export const GALLERY_ORIGINAL_EXTS = [
	"jpg",
	"jpeg",
	"png",
	"gif",
	"webp",
] as const;
export type GalleryOriginalExt = (typeof GALLERY_ORIGINAL_EXTS)[number];

/** A picture's key: 12 hex digits (the archive used the start of its MD5). */
export const GALLERY_KEY_RE = /^[0-9a-f]{12}$/;

/** Pictures per page of `GET /api/gallery/:set`. */
export const GALLERY_PAGE_DEFAULT = 500;
export const GALLERY_PAGE_MAX = 1000;

export const GALLERY_NAME_MAX = 200;
export const GALLERY_CAPTION_MAX = 300;

export const gallerySetSchema = z.enum(GALLERY_SETS);

export const galleryParamSchema = z.object({ set: gallerySetSchema });

export const galleryQuerySchema = z.object({
	/** `nextCursor` of the page before. */
	cursor: z
		.string()
		.max(64)
		.regex(/^[0-9A-Za-z_-]+$/)
		.optional(),
	limit: z.coerce
		.number()
		.int()
		.min(1)
		.max(GALLERY_PAGE_MAX)
		.default(GALLERY_PAGE_DEFAULT),
	/** Only pictures of this year (by the time they are sorted by). */
	year: z.coerce.number().int().min(2000).max(2100).optional(),
});
export type GalleryQuery = z.infer<typeof galleryQuerySchema>;

const iso = z.string().describe("ISO 8601 time (UTC)");

export const galleryCreditSchema = z.object({
	name: z.string(),
	/** Profile of the player who sent it in (submissions only). */
	userId: z.string().optional(),
});

/** One picture of a wall. */
export const galleryPictureSchema = z.object({
	caption: z.string().optional(),
	/** Average colour ("#3a4f6b"), shown until the picture has loaded. */
	color: z.string(),
	credit: galleryCreditSchema.optional(),
	/**
	 * When the picture is sorted by: the time in a Steam screenshot's name,
	 * else the file date on the old server (archive) or the upload time.
	 */
	date: iso,
	height: z.number().int(),
	/** The key: file name of every stored version (`<id>.webp`). */
	id: z.string(),
	map: z.string().optional(),
	/** The original file name. */
	name: z.string(),
	width: z.number().int(),
});
export type GalleryPicture = z.infer<typeof galleryPictureSchema>;

export const galleryPageSchema = z.object({
	/** Date of the oldest picture of the set (ISO), null when empty. */
	from: iso.nullable(),
	images: z.array(galleryPictureSchema),
	/** Pass as `cursor` for the next page; null on the last one. */
	nextCursor: z.string().nullable(),
	set: gallerySetSchema,
	/** Date of the newest picture of the set (ISO), null when empty. */
	to: iso.nullable(),
	/** Every visible picture of the set (all years). */
	total: z.number().int(),
	/** Pictures per year ("2021": 1574). */
	years: z.record(z.string(), z.number().int()),
});
export type GalleryPage = z.infer<typeof galleryPageSchema>;
