// Game domain router: maps (map database; docs/game/api/maps.md). Mounted by
// ../index.ts at /api/game/v1 behind the Bearer server-token middleware.
//
//   GET /maps/rating?map=&steamId=   may the rating menu open for this player (MapRatingStatus)
import { MapRatingStatus, MapRatingStatusQuery } from "@hype/game-contract";
import { Hono } from "hono";

import { validate } from "../../../lib/http";
import { describe } from "../../../lib/route-meta";
import { ratingStatus } from "../../../services/maps/rating";
import type { GameEnv } from "../auth";
import { perServerLimit } from "../auth";

export const mapsGameRoutes = new Hono<GameEnv>().get(
	"/maps/rating",
	describe({
		response: MapRatingStatus,
		summary: "May the map rating menu open for this player",
		tags: ["game"],
	}),
	perServerLimit("game.maps.rating", 600),
	validate("query", MapRatingStatusQuery),
	async (c) => {
		const { map, steamId } = c.req.valid("query");
		return c.json(MapRatingStatus.parse(await ratingStatus(map, steamId)));
	}
);
