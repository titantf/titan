// Legend loot (#863): what the legends dropped. Mounted at /api/legends/loot
// by ./legends.ts.
//
//   GET /:slot              anyone  the boss page: the loot of the legend in `slot` (cached 30 s)
//   GET /players/:steamId   anyone  a profile: the loot a player earned from legends (hidden when private, but not from them and moderators)

import { legendSlotParamSchema } from "@hype/contracts/legends-hunt";
import {
	legendBossLootSchema,
	legendLootPlayerParamSchema,
	legendPlayerLootSchema,
} from "@hype/contracts/legends-loot";
import { Hono } from "hono";

import { type AppEnv, cacheFor, rateLimit, validate } from "../lib/http";
import { describe } from "../lib/route-meta";
import { bossLoot, playerLoot } from "../services/legends/loot-read";
import { legendsNotFound } from "../services/legends/roster";

const TAGS = ["legends"];

const playerLimit = rateLimit({
	key: "legends.loot.player",
	max: 60,
	windowMs: 60_000,
});

export const legendsLootRoutes = new Hono<AppEnv>()
	.get(
		"/players/:steamId",
		describe({
			response: legendPlayerLootSchema,
			summary: "The loot a player earned from the legends, newest first",
			tags: TAGS,
		}),
		playerLimit,
		validate("param", legendLootPlayerParamSchema),
		async (c) =>
			c.json(await playerLoot(c.req.valid("param").steamId, c.get("user")))
	)
	.get(
		"/:slot",
		describe({
			errors: [{ code: "LEGENDS_NOT_FOUND", status: 404 }],
			response: legendBossLootSchema,
			summary: "What a legend dropped and to whom, newest first",
			tags: TAGS,
		}),
		validate("param", legendSlotParamSchema),
		async (c) => {
			const loot = await bossLoot(c.req.valid("param").slot);
			if (!loot) {
				throw legendsNotFound();
			}
			cacheFor(c, 30, { staleWhileRevalidate: 30 });
			return c.json(loot);
		}
	);
