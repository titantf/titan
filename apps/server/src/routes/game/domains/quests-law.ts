// Game domain router: quests-law — owned by the quests-law domain (docs/game/ARCHITECTURE.md
// §15.2). Mounted by ../index.ts at /api/game/v1 behind the Bearer server-token
// middleware (`c.get("gameServer")`).
//
//   GET /law/modules                                law module catalogue (+ class amount|count), rev
//   GET /missions/pool?categories=&gamemode=&map=   team mission pool for this server (plugin draws)
//   GET /battlepass/:campaign                       reward track of a campaign (`current` = active)
import { MissionPoolQuery } from "@hype/game-contract";
import { Hono } from "hono";
import { z } from "zod";

import { notFound, validate } from "../../../lib/http";
import { battlepassTrack } from "../../../services/game/quests-law/battlepass";
import {
	lawModules,
	missionPool,
} from "../../../services/game/quests-law/catalog";
import type { GameEnv } from "../auth";
import { perServerLimit } from "../auth";

const CampaignParam = z.object({
	campaign: z
		.string()
		.min(1)
		.max(64)
		.regex(/^[A-Za-z0-9_-]+$/u, "Invalid campaign"),
});

export const questsLawGameRoutes = new Hono<GameEnv>()
	.get("/law/modules", perServerLimit("game.law.modules", 60), async (c) =>
		c.json(await lawModules())
	)
	.get(
		"/missions/pool",
		perServerLimit("game.missions.pool", 60),
		validate("query", MissionPoolQuery),
		async (c) => c.json(await missionPool(c.req.valid("query")))
	)
	.get(
		"/battlepass/:campaign",
		perServerLimit("game.battlepass.track", 60),
		validate("param", CampaignParam),
		async (c) => {
			const track = await battlepassTrack(c.req.valid("param").campaign);
			if (!track) {
				throw notFound("Unknown campaign");
			}
			return c.json(track);
		}
	);
