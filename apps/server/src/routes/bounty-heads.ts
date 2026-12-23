// Bounty heads (#52): the trophy shelf of a profile.
// Mounted at /api/bounty-heads by ./index.ts.
//
//   GET /players/:steamId   public   the heads a player holds, newest first
import { trophyShelfSchema } from "@hype/contracts/bounty-head";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, validate } from "../lib/http";
import { describe } from "../lib/route-meta";
import { trophyShelf } from "../services/bounty-heads/shelf";
import { viewerOf } from "./social/context";

const steamIdParam = z.object({ steamId: z.string().regex(/^\d{17}$/) });

export const bountyHeadRoutes = new Hono<AppEnv>()
	/** GET /api/bounty-heads/players/:steamId → { heads, total } */
	.get(
		"/players/:steamId",
		describe({
			response: trophyShelfSchema,
			summary: "The bounty heads on a player's trophy shelf, newest first",
			tags: ["social"],
		}),
		validate("param", steamIdParam),
		async (c) =>
			c.json(await trophyShelf(c.req.valid("param").steamId, viewerOf(c)))
	);
