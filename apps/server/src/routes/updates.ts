// Work package: updates (the /updates hub). Mounted at /api/updates.
//   GET /api/updates               timeline page: ?type=&year=&q=&page=
//   GET /api/updates/facets        types and years that have entries
//   GET /api/updates/sitemap       every entry's slug and last change
//   GET /api/updates/rss           the newest entries (RSS 2.0)
//   GET /api/updates/media/:file   a re-hosted picture (by content hash)
//   GET /api/updates/:slug         one entry
// All public reads, the same for everybody. Rows are written only by the
// importers (services/updates, jobs/pkg-updates.ts); no route writes.
import {
	UPDATE_SLUG_MAX,
	UPDATE_SLUG_RE,
	type UpdateEntry,
	type UpdatesFacets,
	updateEntrySchema,
	updatesFacetsSchema,
	updatesPageSchema,
	updatesQuerySchema,
	updatesSitemapSchema,
} from "@hype/contracts/updates";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	cacheFor,
	notFound,
	rateLimit,
	validate,
} from "../lib/http";
import { describe } from "../lib/route-meta";
import { absoluteSiteUrl } from "../lib/site";
import { renderRss } from "../services/social/rss";
import { MEDIA_FILE_RE, readImage } from "../services/updates/media";
import {
	getUpdate,
	listUpdates,
	rssEntries,
	sitemapEntries,
	updateFacets,
} from "../services/updates/queries";

/** Seconds browsers, the CDN and the web's data cache reuse a read. */
export const UPDATES_CACHE_SECONDS = 60;
/** Pictures never change under their hash. */
const MEDIA_CACHE_SECONDS = 31_536_000;

/** Abuse guard per address; the shared caches answer most reads. */
const updatesReadLimit = rateLimit({
	by: "ip",
	key: "updates.read",
	max: 240,
	store: "memory",
	windowMs: 60_000,
});

const slugParamSchema = z.object({
	slug: z.string().max(UPDATE_SLUG_MAX).regex(UPDATE_SLUG_RE),
});
const fileParamSchema = z.object({ file: z.string().regex(MEDIA_FILE_RE) });

const shared = (c: Parameters<typeof cacheFor>[0]) =>
	cacheFor(c, UPDATES_CACHE_SECONDS, {
		staleWhileRevalidate: UPDATES_CACHE_SECONDS * 2,
	});

export const updatesRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			errors: [{ code: "SEARCH_BUSY", status: 503 }],
			response: updatesPageSchema,
			summary:
				"Timeline of every update, newest first, with type and year filters and search",
		}),
		updatesReadLimit,
		validate("query", updatesQuerySchema),
		async (c) => {
			const body = await listUpdates(c.req.valid("query"));
			shared(c);
			return c.json(body);
		}
	)
	.get(
		"/facets",
		describe({
			response: updatesFacetsSchema,
			summary: "Types and years that have updates, with counts",
		}),
		updatesReadLimit,
		async (c) => {
			const body: UpdatesFacets = await updateFacets();
			shared(c);
			return c.json(body);
		}
	)
	.get(
		"/sitemap",
		describe({
			response: updatesSitemapSchema,
			summary: "Every update's slug and last change (for the sitemap)",
		}),
		updatesReadLimit,
		async (c) => {
			const body = await sitemapEntries();
			shared(c);
			return c.json(body);
		}
	)
	.get(
		"/rss",
		describe({
			contentType: "application/rss+xml",
			summary: "The newest updates (RSS 2.0)",
		}),
		updatesReadLimit,
		async () => {
			const xml = renderRss({
				description:
					"Every titan.tf update: announcements, blog posts, patch notes, events and promos.",
				items: await rssEntries(),
				link: absoluteSiteUrl("/updates"),
				selfUrl: absoluteSiteUrl("/updates/rss.xml"),
				title: "titan.tf updates",
			});
			return new Response(xml, {
				headers: {
					"cache-control": `public, max-age=${UPDATES_CACHE_SECONDS * 5}`,
					"content-type": "application/rss+xml; charset=utf-8",
				},
			});
		}
	)
	.get(
		"/media/:file",
		describe({
			contentType: "image/png",
			errors: [{ code: "NOT_FOUND", status: 404 }],
			summary:
				"A picture of an imported post, kept on the site (by content hash)",
		}),
		validate("param", fileParamSchema),
		async (c) => {
			const image = await readImage(c.req.valid("param").file);
			if (!image) {
				throw notFound("No such picture.");
			}
			return new Response(Buffer.from(image.bytes), {
				headers: {
					"cache-control": `public, max-age=${MEDIA_CACHE_SECONDS}, immutable`,
					"content-type": image.contentType,
					"x-content-type-options": "nosniff",
				},
			});
		}
	)
	.get(
		"/:slug",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: updateEntrySchema,
			summary:
				"One update with its body (or the record it points at) and its neighbours",
		}),
		updatesReadLimit,
		validate("param", slugParamSchema),
		async (c) => {
			const entry = await getUpdate(c.req.valid("param").slug);
			if (!entry) {
				throw notFound("No update has this address.");
			}
			const body: UpdateEntry = entry;
			shared(c);
			return c.json(body);
		}
	);
