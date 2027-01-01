// The prize pool of the caller's own guild (#6339), under /api/casino, so the
// 18+ check of the giveaways (lib/age-gate) also covers putting items in.
// An item leaves it through POST /api/casino/giveaways with `fromPool`.
import {
	GUILD_POOL,
	guildPoolAddedSchema,
	guildPoolSchema,
} from "@hype/contracts/guild-pool";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { addToPool, guildPool } from "../services/casino/guild-pool";

export const guildPoolRoutes = new Hono<AppEnv>()
	/** GET /api/casino/guild-pool: what is in it and who added it. */
	.get(
		"/",
		describe({
			response: guildPoolSchema,
			summary: "The prize pool of your guild",
		}),
		requireUser,
		async (c) => c.json(await guildPool(currentUser(c).id))
	)
	/** POST /api/casino/guild-pool: put inventory items in, for good. */
	.post(
		"/",
		describe({
			response: guildPoolAddedSchema,
			status: 201,
			summary: "Put items in the prize pool of your guild",
		}),
		requireUser,
		rateLimit({ key: "casino.guild-pool.add", max: 20, windowMs: 60_000 }),
		idempotent(),
		validate(
			"json",
			z.object({ itemIds: z.array(objectId).min(1).max(GUILD_POOL.maxAdd) })
		),
		async (c) =>
			c.json(
				await addToPool(currentUser(c).id, c.req.valid("json").itemIds),
				201
			)
	);
