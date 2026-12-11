// The head of a trader's page: who they are and how many live posts they
// have. Their posts come from the browse lists with ownerId. Public.
// Mounted at /api/tf2/trading/traders.
//
//   GET /:steamId   a trader by SteamID64 (404 while they have no visible post)

import { traderPageSchema } from "@hype/contracts/tf2-trading/posts";
import { steamId64Schema } from "@hype/contracts/tf2-trading/steam";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { traderPage } from "../../services/tf2/trading/traders/trader-service";
import { noQuery, readLimit } from "./shared";

export const traderRoutes = new Hono<AppEnv>().get(
	"/:steamId",
	describe({
		response: traderPageSchema,
		summary: "A trader of the Outpost with their count of live trades",
	}),
	readLimit,
	validate("param", z.object({ steamId: steamId64Schema })),
	validate("query", noQuery),
	async (c) => c.json(await traderPage(c.req.valid("param").steamId))
);
