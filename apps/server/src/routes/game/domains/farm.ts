// Game domain router: farm — owned by the farm domain (Titan Farm in game).
// Mounted by ../index.ts at /api/game/v1 behind the Bearer server-token
// middleware (`c.get("gameServer")`).
//
//   GET /players/:id/farm    the player's farm (`FarmGameState`; private: the
//                            player must be present on the calling server)
import { FarmGameState, SteamId64 } from "@hype/game-contract";
import { Hono } from "hono";
import { z } from "zod";

import { validate } from "../../../lib/http";
import { describe } from "../../../lib/route-meta";
import { getFarm } from "../../../services/farm/farm";
import { toGameState } from "../../../services/game/farm/state";
import { userBySteamId } from "../../../services/social/follows";
import type { GameEnv } from "../auth";
import { perServerLimit } from "../auth";
import { assertPrivateRead } from "../private-reads";

export const farmGameRoutes = new Hono<GameEnv>().get(
	"/players/:steamId64/farm",
	describe({
		errors: [
			{ code: "PLAYER_NOT_FOUND", status: 404 },
			{ code: "NOT_PRESENT", status: 403 },
			{ code: "FORBIDDEN_CAPABILITY", status: 403 },
		],
		response: FarmGameState,
		summary: "A player's Titan Farm (for the in-game !farm menu)",
		tags: ["game"],
	}),
	perServerLimit("game.farm", 600),
	validate("param", z.object({ steamId64: SteamId64 })),
	async (c) => {
		const { steamId64 } = c.req.valid("param");
		const player = await userBySteamId(steamId64);
		await assertPrivateRead(c, steamId64);
		c.header("cache-control", "no-store");
		return c.json(toGameState(await getFarm(String(player.userId))));
	}
);
