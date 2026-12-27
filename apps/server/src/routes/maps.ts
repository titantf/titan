// Work package: maps (map database). Mounted at /api/maps by ./index.ts.
//   GET /api/maps         the map list: search, mode chips, sorts, cursor pages
//   GET /api/maps/rows    the rows above the list: playing now, top rated, ...
//   GET /api/maps/covers  every map's picture by name
//   GET /api/maps/week    the map of the week
//   GET /api/maps/:name   one map's page: pictures, numbers, people, heatmap
// All are public reads, the same for everybody (@hype/contracts/
// public-reads). The cards are built in services/maps/list.ts, the page in
// services/maps/detail.ts.
import { type MapWeek, mapWeekSchema } from "@hype/contracts/map-week";
import {
	type MapCovers,
	type MapDetail,
	type MapList,
	type MapNextUpdate,
	type MapRows,
	mapCoversSchema,
	mapDetailSchema,
	mapListQuerySchema,
	mapListSchema,
	mapNameParamSchema,
	mapNextUpdateSchema,
	mapRowsQuerySchema,
	mapRowsSchema,
} from "@hype/contracts/maps";
import { Hono } from "hono";

import {
	type AppEnv,
	cacheFor,
	notFound,
	publicReadLimit,
	validate,
} from "../lib/http";
import { describe } from "../lib/route-meta";
import { mapCovers } from "../services/maps/covers";
import { getMapDetail } from "../services/maps/detail";
import { listMaps, mapRows } from "../services/maps/list";
import { getNextMapUpdate } from "../services/maps/next-update";
import { getMapWeek } from "../services/servers/map-week/public";

/** Seconds browsers, the CDN and the web's data cache reuse a list page. */
export const MAP_LIST_CACHE_SECONDS = 30;
/** Seconds they reuse a map's page. */
export const MAP_DETAIL_CACHE_SECONDS = 30;

/** Abuse guard per address; the shared caches answer most reads. */
export const mapsReadLimit = publicReadLimit("maps.read");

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
	// Before "/:name": "next-update" is not a map.
	.get(
		"/next-update",
		describe({
			response: mapNextUpdateSchema,
			summary: "When staff plan the next map rotation update (null: none set)",
		}),
		mapsReadLimit,
		async (c) => {
			const body: MapNextUpdate = await getNextMapUpdate();
			cacheFor(c, MAP_LIST_CACHE_SECONDS, {
				staleWhileRevalidate: MAP_LIST_CACHE_SECONDS * 2,
			});
			return c.json(body);
		}
	)
	// Before "/:name": "rows" is not a map.
	.get(
		"/rows",
		describe({
			response: mapRowsSchema,
			summary:
				"The first maps by players now, play this week, rating, all-time play and date",
		}),
		mapsReadLimit,
		validate("query", mapRowsQuerySchema),
		async (c) => {
			const body: MapRows = await mapRows(c.req.valid("query").mode ?? null);
			cacheFor(c, MAP_LIST_CACHE_SECONDS, {
				staleWhileRevalidate: MAP_LIST_CACHE_SECONDS * 2,
			});
			return c.json(body);
		}
	)
	// Before "/:name": "week" is not a map.
	.get(
		"/week",
		describe({
			response: mapWeekSchema,
			summary: "The map of the week and when the week ends (null: none yet)",
		}),
		mapsReadLimit,
		async (c) => {
			const body: MapWeek = await getMapWeek();
			cacheFor(c, MAP_LIST_CACHE_SECONDS, {
				staleWhileRevalidate: MAP_LIST_CACHE_SECONDS * 2,
			});
			return c.json(body);
		}
	)
	// Before "/:name": "covers" is not a map.
	.get(
		"/covers",
		describe({
			response: mapCoversSchema,
			summary: "Every map's picture, by lower-case BSP name",
		}),
		mapsReadLimit,
		async (c) => {
			const body: MapCovers = {
				covers: Object.fromEntries(await mapCovers()),
			};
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
