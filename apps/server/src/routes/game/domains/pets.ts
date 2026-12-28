// Game domain router: pets — the pet stadiums (#3613). Mounted by ../index.ts at
// /api/game/v1 behind the Bearer server-token middleware.
//
//   GET /pets/stadium?map=   who holds the stadium of a map (`PetStadiumResponse`;
//                            public facts, said in chat when the map starts)
import { PetStadiumQuery, PetStadiumResponse } from "@hype/game-contract";
import { Hono } from "hono";

import { validate } from "../../../lib/http";
import { describe } from "../../../lib/route-meta";
import { stadiumForGame } from "../../../services/inventory/pets/stadium-views";
import { type GameEnv, perServerLimit } from "../auth";

export const petsGameRoutes = new Hono<GameEnv>().get(
	"/pets/stadium",
	describe({
		response: PetStadiumResponse,
		summary: "Who holds the pet stadium of a map",
		tags: ["game"],
	}),
	perServerLimit("game.pets", 60),
	validate("query", PetStadiumQuery),
	async (c) => c.json(await stadiumForGame(c.req.valid("query").map))
);
