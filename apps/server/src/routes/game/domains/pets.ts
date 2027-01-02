// Game domain router: pets — the pet stadiums (#3613). Mounted by ../index.ts at
// /api/game/v1 behind the Bearer server-token middleware.
//
//   GET /pets/stadium?map=           who holds the stadium of a map
//                                    (`PetStadiumResponse`; public facts, said in
//                                    chat when the map starts)
//   GET /players/:id/stadium?map=    that stadium for one player: the pets in it,
//                                    the pets and foods they have and what they can
//                                    do there (#6994, private)
import {
	PetStadiumQuery,
	PetStadiumResponse,
	PlayerStadiumResponse,
	SteamId64,
} from "@hype/game-contract";
import { Hono } from "hono";
import { z } from "zod";

import { validate } from "../../../lib/http";
import { describe } from "../../../lib/route-meta";
import { hasStadiums } from "../../../services/game/items/stadiums";
import {
	playerStadium,
	stadiumForGame,
} from "../../../services/inventory/pets/stadium-game";
import { type GameEnv, gameServer, perServerLimit } from "../auth";
import { privatePlayer } from "../private-reads";

export const petsGameRoutes = new Hono<GameEnv>()
	.get(
		"/pets/stadium",
		describe({
			response: PetStadiumResponse,
			summary: "Who holds the pet stadium of a map",
			tags: ["game"],
		}),
		perServerLimit("game.pets", 60),
		validate("query", PetStadiumQuery),
		async (c) =>
			c.json(
				await stadiumForGame(c.req.valid("query").map, gameServer(c).region)
			)
	)
	.get(
		"/players/:steamId64/stadium",
		describe({
			description:
				"The pet stadium of a map for the menu of `!pets stadium`: who holds it and since when, the pets in it, what the player can do there, and their own pets and foods. Read it again after an `items.stadium.*` event. The player must be on the calling server.",
			response: PlayerStadiumResponse,
			summary: "The pet stadium of a map for one player",
			tags: ["game"],
		}),
		perServerLimit("game.player-stadium", 600),
		validate("param", z.object({ steamId64: SteamId64 })),
		validate("query", PetStadiumQuery),
		async (c) => {
			const player = await privatePlayer(c, c.req.valid("param").steamId64);
			return c.json(
				await playerStadium(
					player.userId,
					c.req.valid("query").map,
					hasStadiums(gameServer(c))
				)
			);
		}
	);
