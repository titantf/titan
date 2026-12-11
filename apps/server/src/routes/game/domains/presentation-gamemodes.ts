// Game domain router: presentation-gamemodes — owned by the presentation-gamemodes domain (docs/game/ARCHITECTURE.md
// §15.2). Mounted by ../index.ts at /api/game/v1 behind the Bearer server-token
// middleware (`c.get("gameServer")`).
//
//   GET /dodgeball/records                         season 2 world record speed + top SR (legacy T_TopSpeed)
//   GET /dodgeball/leaderboard?metric&season&page  top players, 6 per page (legacy dodgeball/top.sp)
import { DodgeballLeaderboardQuery } from "@hype/game-contract";
import { Hono } from "hono";

import { validate } from "../../../lib/http";
import {
	dodgeballLeaderboard,
	dodgeballRecords,
} from "../../../services/game/presentation-gamemodes/dodgeball";
import type { GameEnv } from "../auth";
import { perServerLimit } from "../auth";

export const presentationGamemodesGameRoutes = new Hono<GameEnv>()
	.get(
		"/dodgeball/records",
		perServerLimit("game.dodgeball.records", 120),
		async (c) => c.json(await dodgeballRecords())
	)
	.get(
		"/dodgeball/leaderboard",
		perServerLimit("game.dodgeball.leaderboard", 240),
		validate("query", DodgeballLeaderboardQuery),
		async (c) => c.json(await dodgeballLeaderboard(c.req.valid("query")))
	);
