// Work package: gallery (the picture walls titan.tf/weare and /history).
// Mounted at /api/gallery.
//   GET /api/gallery/:set   one page of a wall, newest first (?cursor&year&limit)
// Public and the same for everybody: rows are written by the archive import
// (scripts/gallery-import.ts) and accepted screenshot submissions.
import {
	type GalleryPage,
	galleryPageSchema,
	galleryParamSchema,
	galleryQuerySchema,
} from "@hype/contracts/gallery";
import { Hono } from "hono";

import { type AppEnv, cacheFor, rateLimit, validate } from "../lib/http";
import { describe } from "../lib/route-meta";
import { listGallery } from "../services/gallery/images";

/** Seconds browsers, the CDN and the web's data cache reuse a page. */
export const GALLERY_CACHE_SECONDS = 300;

const galleryReadLimit = rateLimit({
	by: "ip",
	key: "gallery.read",
	max: 120,
	store: "memory",
	windowMs: 60_000,
});

export const galleryRoutes = new Hono<AppEnv>().get(
	"/:set",
	describe({
		response: galleryPageSchema,
		summary:
			"One page of a picture wall (weare or history), newest first, with the totals per year",
	}),
	galleryReadLimit,
	validate("param", galleryParamSchema),
	validate("query", galleryQuerySchema),
	async (c) => {
		const body: GalleryPage = await listGallery(
			c.req.valid("param").set,
			c.req.valid("query")
		);
		cacheFor(c, GALLERY_CACHE_SECONDS, {
			staleWhileRevalidate: GALLERY_CACHE_SECONDS * 2,
		});
		return c.json(body);
	}
);
