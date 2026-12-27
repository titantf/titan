// Work package: servers
//
// Game servers, heartbeat, RCON, commands, maps, news/updates, connects.
// Mounted at /api/servers by ./index.ts (pre-wired).
//   /api/servers/*          public browser, maps, commands, world map (./servers/public)
//   /api/servers/game/*     game-server plugin API, Bearer server token (./servers/game)
//   /api/servers/version/ci CI patch hook, Bearer CI_PATCH_SECRET (./servers/version)
//   /api/servers/admin/*    staff tooling: RCON, news, versioning, registry (./servers/admin)
//   /api/servers/favorites, PUT /api/servers/:id/favorite  favourites + seeding alerts (./servers/favorites)
//   /api/servers/sponsor/*  a sponsor picks the template of their server (./servers/sponsor)
//   /api/servers/sponsored/*  the panel of a sponsored server's owner and co-admins (./servers/sponsored)
//   POST /api/servers/auto-seed/next, /stop  Auto seed (./servers/auto-seed)
//   /api/servers/boosts     Titan+ members boost a server (./servers/boosts)
//   /api/servers/challenge  an empty server changes to what a player asks for (./servers/challenge)
//   /api/servers/interested  who would play a server, playlist or mission (./servers/interested)
//   /api/servers/party      players who go to a server together (./servers/party)
//   /api/servers/queue      wait for players and connect together (./servers/queue)
import { Hono } from "hono";

import type { AppEnv } from "../lib/http";
import { registerServersChatDirectory } from "../services/servers/chat-directory";
import { adminRoutes } from "./servers/admin";
import { autoSeedRoutes } from "./servers/auto-seed";
import { boostsRoutes } from "./servers/boosts";
import { challengeRoutes } from "./servers/challenge";
import { favoritesRoutes } from "./servers/favorites";
import { gameRoutes } from "./servers/game";
import { interestedRoutes } from "./servers/interested";
import { partyRoutes } from "./servers/party";
import { publicRoutes } from "./servers/public";
import { queueRoutes } from "./servers/queue";
import { sponsorServerRoutes } from "./servers/sponsor";
import { sponsoredRoutes } from "./servers/sponsored";
import { versionRoutes } from "./servers/version";

// Chat reads server status / presence through its adapter.
registerServersChatDirectory();

export const serversRoutes = new Hono<AppEnv>()
	.route("/game", gameRoutes)
	.route("/admin", adminRoutes)
	.route("/version", versionRoutes)
	.route("/sponsored", sponsoredRoutes)
	// Before the public catch-all GET /:id.
	.route("/", favoritesRoutes)
	.route("/auto-seed", autoSeedRoutes)
	.route("/boosts", boostsRoutes)
	.route("/challenge", challengeRoutes)
	.route("/interested", interestedRoutes)
	.route("/party", partyRoutes)
	.route("/queue", queueRoutes)
	.route("/sponsor", sponsorServerRoutes)
	// Public routes last: they end with the catch-all GET /:id.
	.route("/", publicRoutes);
