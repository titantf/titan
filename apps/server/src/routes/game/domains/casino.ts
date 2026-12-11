// Game domain router: casino — owned by the casino domain (docs/game/ARCHITECTURE.md
// §15.2). Mounted by ../index.ts at /api/game/v1 behind the Bearer server-token
// middleware (`c.get("gameServer")`).
//
//   GET /bounties/top?page=&limit=   open bounties by target, biggest first (legacy T_Bounties)
//   GET /casino/jackpot/current      this server's open jackpot round (plugin resume)
import { BountiesTopQuery } from "@hype/game-contract";
import { Hono } from "hono";

import { validate } from "../../../lib/http";
import { topBounties } from "../../../services/game/casino/bounty";
import { currentJackpot } from "../../../services/game/casino/jackpot";
import type { GameEnv } from "../auth";
import { perServerLimit, requireCapability } from "../auth";

export const casinoGameRoutes = new Hono<GameEnv>()
	.get(
		"/bounties/top",
		requireCapability("casino"),
		perServerLimit("game.casino.bountiesTop", 120),
		validate("query", BountiesTopQuery),
		async (c) => {
			const { limit, page } = c.req.valid("query");
			return c.json(await topBounties(page, limit));
		}
	)
	.get(
		"/casino/jackpot/current",
		requireCapability("casino"),
		perServerLimit("game.casino.jackpotCurrent", 120),
		async (c) => c.json(await currentJackpot(c.get("gameServer")._id))
	);
