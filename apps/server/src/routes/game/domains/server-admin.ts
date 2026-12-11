// Game domain router: server-admin — owned by the server-admin domain (docs/game/ARCHITECTURE.md
// §15.2). Mounted by ../index.ts at /api/game/v1 behind the Bearer server-token
// middleware (`c.get("gameServer")`).
//
//   GET /server/welcome    ?gamemode=<sm_servertype>   welcome panel text (null = none)
//   GET /server/commands   ?category&page              categories, or one category's commands
//   GET /server/content    ?page                       download/precache list (paged)
//   GET /servers/hop, GET /players/:steamId64/favorite-servers   server hop (./server-hop.ts)
//
// heartbeat, rcon, seed, news and version are the foundation's v1 aliases of
// /api/servers/game/* (../aliases.ts); the plugin's write path for heartbeat,
// rcon output and seed is the outbox (`server.*` events).
import {
	ServerCommandsQuery,
	ServerCommandsResponse,
	ServerContentQuery,
	ServerContentResponse,
	ServerWelcomeQuery,
	ServerWelcomeResponse,
} from "@hype/game-contract";
import { Hono } from "hono";

import { validate } from "../../../lib/http";
import {
	serverCommands,
	serverContent,
	welcomeText,
} from "../../../services/game/server-admin/reads";
import type { GameEnv } from "../auth";
import { perServerLimit } from "../auth";
import { serverHopGameRoutes } from "./server-hop";

export const serverAdminGameRoutes = new Hono<GameEnv>()
	.get(
		"/server/welcome",
		perServerLimit("game.server.welcome", 120),
		validate("query", ServerWelcomeQuery),
		async (c) =>
			c.json(
				ServerWelcomeResponse.parse(
					await welcomeText(c.req.valid("query").gamemode)
				)
			)
	)
	.get(
		"/server/commands",
		perServerLimit("game.server.commands", 240),
		validate("query", ServerCommandsQuery),
		async (c) =>
			c.json(
				ServerCommandsResponse.parse(await serverCommands(c.req.valid("query")))
			)
	)
	.get(
		"/server/content",
		perServerLimit("game.server.content", 120),
		validate("query", ServerContentQuery),
		async (c) =>
			c.json(
				ServerContentResponse.parse(
					await serverContent(c.req.valid("query").page)
				)
			)
	)
	.route("/", serverHopGameRoutes);
