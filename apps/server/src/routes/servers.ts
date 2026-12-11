// Work package: servers
//
// Game servers, heartbeat, RCON, commands, maps, news/updates, connects.
// Mounted at /api/servers by ./index.ts (pre-wired).
//   /api/servers/*          public browser, maps, commands, world map (./servers/public)
//   /api/servers/game/*     game-server plugin API, Bearer server token (./servers/game)
//   /api/servers/version/ci CI patch hook, Bearer CI_PATCH_SECRET (./servers/version)
//   /api/servers/admin/*    staff tooling: RCON, news, versioning, registry (./servers/admin)
//   /api/servers/favorites, PUT /api/servers/:id/favorite  favourites + seeding alerts (./servers/favorites)
import { Hono } from "hono";

import type { AppEnv } from "../lib/http";
import { registerServersChatDirectory } from "../services/servers/chat-directory";
import { adminRoutes } from "./servers/admin";
import { favoritesRoutes } from "./servers/favorites";
import { gameRoutes } from "./servers/game";
import { publicRoutes } from "./servers/public";
import { versionRoutes } from "./servers/version";

// Chat reads server status / presence through its adapter.
registerServersChatDirectory();

export const serversRoutes = new Hono<AppEnv>()
	.route("/game", gameRoutes)
	.route("/admin", adminRoutes)
	.route("/version", versionRoutes)
	// Before the public catch-all GET /:id.
	.route("/", favoritesRoutes)
	// Public routes last: they end with the catch-all GET /:id.
	.route("/", publicRoutes);
