// Game API v1, mounted at /api/game/v1 (docs/game/ARCHITECTURE.md §11).
// Pre-wired: HTTPS in production, admin (cookie + role) and public (MOTD
// exchange) routers with the 64 KB body limit, then the Bearer routes: token
// check first, then the body limit (before any JSON parsing), the foundation
// routes and one router per domain (domains edit only ./domains/<key>.ts).
import { LIMITS } from "@hype/game-contract";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createMiddleware } from "hono/factory";

import { type AppEnv, errorBody } from "../../lib/http";
// Registers the foundation and every domain before any route is served.
import "../../services/game";
import { adminGameRoutes } from "./admin";
import { aliasRoutes } from "./aliases";
import {
	bearerPrecheck,
	type GameEnv,
	requireGameServer,
	requireHttps,
} from "./auth";
import { bootstrapRoutes } from "./bootstrap";
import { casinoGameRoutes } from "./domains/casino";
import { challengesContractsGameRoutes } from "./domains/challenges-contracts";
import { economyGameRoutes } from "./domains/economy";
import { farmGameRoutes } from "./domains/farm";
import { itemsGameRoutes } from "./domains/items";
import { mapsGameRoutes } from "./domains/maps";
import { mvmMissionsGameRoutes } from "./domains/mvm-missions";
import { outpostGameRoutes } from "./domains/outpost";
import { playersChatGameRoutes } from "./domains/players-chat";
import { presentationGamemodesGameRoutes } from "./domains/presentation-gamemodes";
import { questsLawGameRoutes } from "./domains/quests-law";
import { serverAdminGameRoutes } from "./domains/server-admin";
import { serverPluginsGameRoutes } from "./domains/server-plugins";
import { serverTemplatesGameRoutes } from "./domains/server-templates";
import { storeGameRoutes } from "./domains/store";
import { eventsRoutes } from "./events";
import { motdPublicRoutes, motdTokenRoutes } from "./motd";
import { snapshotRoutes } from "./snapshot";

// `bodyLimit`'s own callback (not a router-level onError): the standard 413 body.
const tooLarge = (c: { json: (b: unknown, s: 413) => Response }) =>
	c.json(errorBody("PAYLOAD_TOO_LARGE", "Request body too large"), 413);

const batchLimit = bodyLimit({
	maxSize: LIMITS.maxBatchBytes,
	onError: tooLarge,
});
const otherLimit = bodyLimit({
	maxSize: LIMITS.maxOtherBodyBytes,
	onError: tooLarge,
});

const BATCH_PATH_RE = /\/events(:|\/)batch$/;

/** 256 KB for the batch endpoint, 64 KB for everything else — enforced before parsing. */
const gameBodyLimit = createMiddleware<AppEnv>((c, next) =>
	BATCH_PATH_RE.test(c.req.path) ? batchLimit(c, next) : otherLimit(c, next)
);

// Token first (no Mongo lookup for a malformed header, no body buffered for
// an unauthenticated request), then the body limit.
const serverRoutes = new Hono<GameEnv>()
	.use(bearerPrecheck)
	.use(requireGameServer)
	.use(gameBodyLimit)
	.route("/", bootstrapRoutes)
	.route("/", eventsRoutes)
	.route("/", snapshotRoutes)
	.route("/", motdTokenRoutes)
	.route("/", aliasRoutes)
	.route("/", playersChatGameRoutes)
	.route("/", economyGameRoutes)
	.route("/", itemsGameRoutes)
	.route("/", storeGameRoutes)
	.route("/", questsLawGameRoutes)
	.route("/", challengesContractsGameRoutes)
	.route("/", casinoGameRoutes)
	.route("/", serverAdminGameRoutes)
	.route("/", presentationGamemodesGameRoutes)
	.route("/", farmGameRoutes)
	.route("/", mapsGameRoutes)
	.route("/", mvmMissionsGameRoutes)
	.route("/", outpostGameRoutes)
	.route("/", serverPluginsGameRoutes)
	.route("/", serverTemplatesGameRoutes);

export const gameV1Routes = new Hono<AppEnv>()
	.use(requireHttps)
	.use("/admin/*", otherLimit)
	.use("/public/*", otherLimit)
	.route("/admin", adminGameRoutes)
	.route("/public", motdPublicRoutes)
	.route("/", serverRoutes as unknown as Hono<AppEnv>);
