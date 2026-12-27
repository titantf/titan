// Work package: seo (search engine listings). Mounted at /api/seo.
//   GET /api/seo/sitemap              every non-empty page of every collection
//   GET /api/seo/sitemap/:type?page=  one page: each detail page's URL id and
//                                     last change (at most 10,000)
// Public reads, the same for everybody; the web's /sitemap.xml and its chunk
// files are built from them (apps/web/src/lib/seo-sitemap.ts).
import {
	seoSitemapIndexSchema,
	seoSitemapPageSchema,
	seoSitemapParamSchema,
	seoSitemapQuerySchema,
} from "@hype/contracts/seo-sitemap";
import { Hono } from "hono";

import { type AppEnv, cacheFor, publicReadLimit, validate } from "../lib/http";
import { describe } from "../lib/route-meta";
import { sitemapIndex, sitemapPage } from "../services/seo/sitemap";

/** Seconds browsers, the CDN and the web's data cache reuse a listing. */
export const SEO_SITEMAP_CACHE_SECONDS = 600;

/** Abuse guard per address; the shared caches answer most reads. */
const seoReadLimit = publicReadLimit("seo.read");

export const seoRoutes = new Hono<AppEnv>()
	.get(
		"/sitemap",
		describe({
			response: seoSitemapIndexSchema,
			summary: "Every page of the sitemap's listings and its last change",
		}),
		seoReadLimit,
		async (c) => {
			const body = await sitemapIndex();
			cacheFor(c, SEO_SITEMAP_CACHE_SECONDS);
			return c.json(body);
		}
	)
	.get(
		"/sitemap/:type",
		describe({
			response: seoSitemapPageSchema,
			summary: "One page of a sitemap listing: page ids and last changes",
		}),
		seoReadLimit,
		validate("param", seoSitemapParamSchema),
		validate("query", seoSitemapQuerySchema),
		async (c) => {
			const { type } = c.req.valid("param");
			const { page } = c.req.valid("query");
			const body = await sitemapPage(type, page);
			cacheFor(c, SEO_SITEMAP_CACHE_SECONDS);
			return c.json(body);
		}
	);
