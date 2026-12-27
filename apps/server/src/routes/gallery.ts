// Work package: gallery (the picture walls titan.tf/weare and /history, and
// the players' screenshots of a map: /maps?map=<name>).
// Mounted at /api/gallery.
//   GET /api/gallery/:set   one page of a wall, newest first (?cursor&year&limit),
//                           or what was added last (?order=added&limit, not cached)
// Public and the same for everybody: rows are written by the archive import
// (scripts/gallery-import.ts) and accepted screenshot submissions.
import {
	type GalleryPage,
	galleryPageSchema,
	galleryParamSchema,
	galleryQuerySchema,
} from "@hype/contracts/gallery";
import { Hono } from "hono";

import { type AppEnv, cacheFor, publicReadLimit, validate } from "../lib/http";
import { describe } from "../lib/route-meta";
import { listGallery } from "../services/gallery/images";

/** Seconds browsers, the CDN and the web's data cache reuse a page. */
export const GALLERY_CACHE_SECONDS = 300;

const galleryReadLimit = publicReadLimit("gallery.read");

export const galleryRoutes = new Hono<AppEnv>().get(
	"/:set",
	describe({
		response: galleryPageSchema,
		summary:
			"One page of a picture wall (weare or history) or of the players' screenshots of maps (maps, one map with map=), newest first (or last added first with order=added), with the totals per year",
	}),
	galleryReadLimit,
	validate("param", galleryParamSchema),
	validate("query", galleryQuerySchema),
	async (c) => {
		const query = c.req.valid("query");
		const body: GalleryPage = await listGallery(
			c.req.valid("param").set,
			query
		);
		if (query.order === "added") {
			// What staff accepted a moment ago has to be in it.
			c.header("Cache-Control", "no-store");
		} else {
			cacheFor(c, GALLERY_CACHE_SECONDS, {
				staleWhileRevalidate: GALLERY_CACHE_SECONDS * 2,
			});
		}
		return c.json(body);
	}
);
