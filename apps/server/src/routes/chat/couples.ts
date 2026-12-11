// Weddings: couples leaderboard (legacy couples.php).
//
//   GET /couples?page=&limit=&q=&sort=   ranked couples (page pagination;
//        q: words in a partner's name or SteamID; sort: rank, newest or
//        oldest, ranks always stay the place on the board)
//   GET /couples/:steamId          the couple a player is part of

import { COUPLE_SORTS } from "@hype/contracts/chat-lists";
import { pageQuerySchema, parsePage } from "@hype/db/lib/pagination";
import { isSteamId64 } from "@hype/db/lib/steamid";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { validate } from "../../lib/http";
import { listSort } from "../../lib/list-options-query";
import { listSearchQ } from "../../lib/list-search-query";
import { describe } from "../../lib/route-meta";
import { coupleOf, listCouples } from "../../services/chat/couples";

const tags = ["chat"];

export const coupleRoutes = new Hono<AppEnv>()
	.get(
		"/couples",
		describe({ summary: "Couples leaderboard", tags }),
		validate(
			"query",
			pageQuerySchema.extend({
				q: listSearchQ,
				sort: listSort(COUPLE_SORTS, "rank"),
			})
		),
		async (c) => {
			const query = c.req.valid("query");
			return c.json(await listCouples(parsePage(query), query.q, query.sort));
		}
	)
	.get(
		"/couples/:steamId",
		describe({ summary: "The couple a player is part of", tags }),
		validate(
			"param",
			z.object({ steamId: z.string().refine(isSteamId64, "Invalid SteamID") })
		),
		async (c) =>
			c.json({ couple: await coupleOf(c.req.valid("param").steamId) })
	);
