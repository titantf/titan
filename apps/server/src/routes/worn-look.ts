// Work package: worn-look ("Worn in game" on the profile).
// Mounted at /api/worn-look by ./index.ts.
//
//   GET /players/:steamId   public     what a player last wore, per class
//   PUT /                   signed in  show or hide your own card { hidden }
import {
	wornHideBodySchema,
	wornHideResultSchema,
	wornLooksSchema,
} from "@hype/contracts/worn-look";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, rateLimit, requireUser, validate } from "../lib/http";
import { describe } from "../lib/route-meta";
import { setWornHidden, wornLooks } from "../services/worn-look/looks";
import { actorOf, viewerOf } from "./social/context";

const steamIdParam = z.object({ steamId: z.string().regex(/^\d{17}$/) });
const hideLimit = rateLimit({
	key: "worn-look.hide",
	max: 30,
	store: "memory",
	windowMs: 60_000,
});

export const wornLookRoutes = new Hono<AppEnv>()
	/** GET /api/worn-look/players/:steamId → { hidden, looks } */
	.get(
		"/players/:steamId",
		describe({
			response: wornLooksSchema,
			summary: "What a player last wore in game, per class",
			tags: ["social"],
		}),
		validate("param", steamIdParam),
		async (c) =>
			c.json(await wornLooks(c.req.valid("param").steamId, viewerOf(c)))
	)
	/** PUT /api/worn-look { hidden } → { hidden } */
	.put(
		"/",
		describe({
			response: wornHideResultSchema,
			summary: "Show or hide your own Worn in game card",
			tags: ["social"],
		}),
		requireUser,
		hideLimit,
		validate("json", wornHideBodySchema),
		async (c) => {
			const actor = actorOf(c);
			return c.json(
				await setWornHidden(
					{ steamId: actor.steamId, userId: actor.id },
					c.req.valid("json").hidden
				)
			);
		}
	);
