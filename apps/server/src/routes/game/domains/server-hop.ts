// Game routes of the server hop (server-admin domain, docs/game/ARCHITECTURE.md
// §15.2), mounted by ./server-admin.ts behind the Bearer server-token middleware.
//
//   GET /servers/hop                               hop list for the calling server (ETag/304)
//   GET /players/:steamId64/favorite-servers       website favourites of a present player
//
// Feeds titan-hop (`!hop`, `!servers`, `!serverhop` and the chat advert). The
// plugin keeps one shared copy and refreshes it at most every
// HOP_REFRESH_SECONDS, so 120 lists per minute and server is generous.
import {
	FavoriteServersResponse,
	ServerHopResponse,
	SteamId64,
} from "@hype/game-contract";
import { Hono } from "hono";
import { z } from "zod";

import { HttpError, validate } from "../../../lib/http";
import { describe } from "../../../lib/route-meta";
import {
	presentOnServer,
	privateReadsAllowed,
} from "../../../services/game/core/presence";
import {
	favoriteServerIds,
	serverHopList,
} from "../../../services/game/server-admin/hop";
import type { GameEnv } from "../auth";
import { gameServer, perServerLimit } from "../auth";
import { jsonWithEtag } from "../etag";

export const serverHopGameRoutes = new Hono<GameEnv>()
	.get(
		"/servers/hop",
		describe({
			response: ServerHopResponse,
			summary: "Server hop list with the caller marked (ETag/304)",
		}),
		perServerLimit("game.server.hop", 120),
		async (c) =>
			jsonWithEtag(
				c,
				ServerHopResponse.parse(await serverHopList(String(gameServer(c)._id)))
			)
	)
	.get(
		"/players/:steamId64/favorite-servers",
		describe({
			response: FavoriteServersResponse,
			summary: "Favourite servers of a player present on this server",
		}),
		perServerLimit("game.server.favorites", 240),
		validate("param", z.object({ steamId64: SteamId64 })),
		async (c) => {
			const { steamId64 } = c.req.valid("param");
			const server = gameServer(c);
			// A player's favourites are account data: only for players on this server.
			if (!privateReadsAllowed(server)) {
				throw new HttpError(
					403,
					"FORBIDDEN_CAPABILITY",
					"This server may not read private player data."
				);
			}
			const present = await presentOnServer(
				server._id,
				[steamId64],
				new Date()
			);
			if (!present.has(steamId64)) {
				throw new HttpError(403, "NOT_PRESENT", "Player is not on this server");
			}
			return c.json(
				FavoriteServersResponse.parse({
					serverIds: await favoriteServerIds(steamId64),
				})
			);
		}
	);
