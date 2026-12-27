/**
 * Sitemap listings (`GET /api/seo/sitemap`, `GET /api/seo/sitemap/:type`):
 * the detail pages search engines should know about, as the id each page's
 * URL is built from and when it last changed. The web turns them into the
 * chunked sitemap under /sitemap.xml (apps/web/src/lib/seo-sitemap.ts).
 */
import { z } from "zod";

/** Most URLs one sitemap file may hold (sitemaps.org). */
export const SITEMAP_PAGE_SIZE = 10_000;

/** Highest page a listing answers (well above any collection's size). */
export const SITEMAP_PAGE_MAX = 5000;

/** The listed collections, each one kind of detail page. */
export const SITEMAP_COLLECTIONS = [
	"profiles",
	"forum-threads",
	"forum-categories",
	"items",
	"catalog-items",
	"servers",
	"battlepasses",
	"maps",
	"guilds",
	"workshop",
	"workshop-collections",
	"workshop-contracts",
	"votes",
	"events",
	"calendar",
	"support-topics",
	"mvm-missions",
] as const;
export type SitemapCollection = (typeof SITEMAP_COLLECTIONS)[number];

const iso = z.string().describe("ISO 8601 time (UTC)");

export const sitemapCollectionSchema = z.enum(SITEMAP_COLLECTIONS);

export const seoSitemapParamSchema = z.object({
	type: sitemapCollectionSchema,
});

export const seoSitemapQuerySchema = z.object({
	page: z.coerce.number().int().min(1).max(SITEMAP_PAGE_MAX).default(1),
});

/** One page of one collection: at most SITEMAP_PAGE_SIZE ids. */
export const seoSitemapChunkSchema = z.object({
	/**
	 * Newest change among the page's entries (profiles: the newest of the
	 * whole collection, as reading every profile to split it would cost more).
	 */
	lastModified: iso,
	page: z.number().int().min(1),
	type: sitemapCollectionSchema,
});
export type SeoSitemapChunk = z.infer<typeof seoSitemapChunkSchema>;

/** Every non-empty page of every collection (a collection with none is left out). */
export const seoSitemapIndexSchema = z.object({
	chunks: z.array(seoSitemapChunkSchema),
});
export type SeoSitemapIndex = z.infer<typeof seoSitemapIndexSchema>;

export const seoSitemapItemSchema = z.object({
	/** The page's URL segment (steamId, ObjectId, slug, number or map name). */
	id: z.string(),
	lastModified: iso,
});
export type SeoSitemapItem = z.infer<typeof seoSitemapItemSchema>;

export const seoSitemapPageSchema = z.object({
	items: z.array(seoSitemapItemSchema),
});
export type SeoSitemapPage = z.infer<typeof seoSitemapPageSchema>;

/** What a profile's page shows besides its name and avatar. */
export interface ProfileSubstance {
	hasBio: boolean;
	/** Something on its Featured Items card; other items are not on the page. */
	hasItems: boolean;
	/** Enough play for the page to show hours. */
	hasPlaytime: boolean;
	hasPosts: boolean;
}

/**
 * A thin profile has no bio, no hours, no featured items and no posts: its page
 * is a name and an avatar, so it stays out of the sitemap.
 */
export const isThinProfile = (p: ProfileSubstance): boolean =>
	!(p.hasBio || p.hasItems || p.hasPlaytime || p.hasPosts);
