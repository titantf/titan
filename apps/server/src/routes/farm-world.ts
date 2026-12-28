// The farm world: farms of other players to visit. Mounted at
// /api/farm/world by ./index.ts. Open to everyone; a signed-in player also
// gets what a friend may do there, and does not see who they blocked.
//
//   GET /?cursor&limit&q=   the farms, in the order they were started
//   GET /:steamId           one player's farm, to look at
import {
	FARM_WORLD_PAGE,
	FARM_WORLD_SEARCH_MAX,
	farmVisitSchema,
	farmWorldPageSchema,
} from "@hype/contracts/farm-world";
import { cursorQuerySchema, MAX_LIMIT } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, rateLimit, validate } from "../lib/http";
import { describe } from "../lib/route-meta";
import { farmErrorDocs } from "../services/farm/errors";
import { listWorld, visitFarm } from "../services/farm/world";
import { viewerOf } from "./social/context";

const listLimit = rateLimit({
	key: "farm.world",
	max: 120,
	store: "memory",
	windowMs: 60_000,
});
const visitLimit = rateLimit({
	key: "farm.world.visit",
	max: 120,
	store: "memory",
	windowMs: 60_000,
});

const worldQuery = cursorQuerySchema.extend({
	limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(FARM_WORLD_PAGE),
	q: z.string().trim().max(FARM_WORLD_SEARCH_MAX).optional(),
});

const steamIdParam = z.object({
	steamId: z.string().regex(/^\d{17}$/, "Invalid SteamID64"),
});

export const farmWorldRoutes = new Hono<AppEnv>()
	/** GET /api/farm/world → { items, nextCursor }. */
	.get(
		"/",
		describe({
			errors: [
				{ code: "INVALID_CURSOR", status: 400 },
				{ code: "SEARCH_BUSY", status: 503 },
			],
			response: farmWorldPageSchema,
			summary: "The farms you can visit, in the order they were started",
			tags: ["farm"],
		}),
		listLimit,
		validate("query", worldQuery),
		async (c) =>
			c.json(await listWorld(c.req.valid("query"), viewerOf(c), new Date()))
	)
	/** GET /api/farm/world/:steamId → the farm as a visitor sees it. */
	.get(
		"/:steamId",
		describe({
			errors: farmErrorDocs("playerNotFound"),
			response: farmVisitSchema,
			summary: "One player's farm, to look at",
			tags: ["farm"],
		}),
		visitLimit,
		validate("param", steamIdParam),
		async (c) =>
			c.json(
				await visitFarm(c.req.valid("param").steamId, viewerOf(c), new Date())
			)
	);
