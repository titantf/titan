// Work package: maps (map database). Mounted at /api/maps by ./index.ts.
//   GET /api/maps         the map list: search, mode chips, sorts, cursor pages
//   GET /api/maps/:name   one map's page: pictures, numbers, people, heatmap
// Both are public reads, the same for everybody (@hype/contracts/
// public-reads). The cards are built in services/maps/list.ts, the page in
// services/maps/detail.ts.
import type { MapDetail, MapList } from "@hype/contracts/maps";
import {
	mapDetailSchema,
	mapListQuerySchema,
	mapListSchema,
	mapNameParamSchema,
} from "@hype/contracts/maps";
import { Hono } from "hono";
import type { AppEnv } from "../lib/http";
import { cacheFor, notFound, rateLimit, validate } from "../lib/http";
import { describe } from "../lib/route-meta";
import { getMapDetail } from "../services/maps/detail";
import { listMaps } from "../services/maps/list";

/** Seconds browsers, the CDN and the web's data cache reuse a list page. */
export const MAP_LIST_CACHE_SECONDS = 30;
/** Seconds they reuse a map's page. */
export const MAP_DETAIL_CACHE_SECONDS = 30;

/** Abuse guard per address; the shared caches answer most reads. */
export const mapsReadLimit = rateLimit({
	by: "ip",
	key: "maps.read",
	max: 240,
	store: "memory",
	windowMs: 60_000,
});

export const mapsRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			errors: [{ code: "INVALID_CURSOR", status: 400 }],
			response: mapListSchema,
			summary:
				"Maps of our servers with ratings, play in the last 30 days and players now",
		}),
		mapsReadLimit,
		validate("query", mapListQuerySchema),
		async (c) => {
			const body: MapList = await listMaps(c.req.valid("query"));
			cacheFor(c, MAP_LIST_CACHE_SECONDS, {
				staleWhileRevalidate: MAP_LIST_CACHE_SECONDS * 2,
			});
			return c.json(body);
		}
	)
	.get(
		"/:name",
		describe({
			errors: [
				{
					code: "NOT_FOUND",
					description: "No map of the library or of our servers has this name",
					status: 404,
				},
			],
			response: mapDetailSchema,
			summary:
				"One map: pictures, rating, play numbers, top players, records and heatmap",
		}),
		mapsReadLimit,
		validate("param", mapNameParamSchema),
		async (c) => {
			const detail = await getMapDetail(c.req.valid("param").name);
			if (!detail) {
				throw notFound("No map has this name.");
			}
			const body: MapDetail = detail;
			cacheFor(c, MAP_DETAIL_CACHE_SECONDS, {
				staleWhileRevalidate: MAP_DETAIL_CACHE_SECONDS * 2,
			});
			return c.json(body);
		}
	);
