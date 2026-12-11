// Game-server plugin API (/api/servers/game/*). Replaces the plugin's direct
// MySQL writes. Auth: `Authorization: Bearer <server token>` (no cookies →
// exempt from CSRF). Tokens are issued per server from the admin registry.
import type { mongoose } from "@hype/db";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import {
	HttpError,
	notFound,
	objectId,
	rateLimit,
	unauthorized,
	validate,
} from "../../lib/http";
import { describe, documentAuth } from "../../lib/route-meta";
import { cleanText } from "../../lib/sanitize";
import { toServerNewsDto } from "../../services/servers/dto";
import {
	ackRconCommand,
	activeNews,
	addPlaytime,
	claimRconCommands,
	createSeed,
	getGameVersion,
	recordConnect,
	recordDisconnect,
	recordHeartbeat,
	serverFromToken,
} from "../../services/servers/game";

export interface GameServerCtx {
	_id: mongoose.Types.ObjectId;
	address: string;
	/** Game API v1 trust tier (`community` when unset). */
	trust: string;
}

type GameEnv = AppEnv & { Variables: { gameServer: GameServerCtx } };

const requireGameServer = createMiddleware<GameEnv>(async (c, next) => {
	const header = c.req.header("authorization") ?? "";
	const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
	if (!token) {
		throw unauthorized("Server token required");
	}
	const server = await serverFromToken(token);
	if (!server) {
		throw unauthorized("Invalid server token");
	}
	if (server.suspendedAt) {
		throw new HttpError(403, "SUSPENDED", "Server token suspended");
	}
	c.set("gameServer", {
		_id: server._id,
		address: server.address,
		trust: (server as { trust?: string | null }).trust ?? "community",
	});
	await next();
});

const gameServer = (c: { get: (k: "gameServer") => GameServerCtx }) =>
	c.get("gameServer");

const str = (max: number) =>
	z
		.string()
		.max(max * 4)
		.default("")
		.transform((s) => cleanText(s, max));
const count = z.number().int().min(0).max(1000).default(0);
const steamIdInput = z.string().trim().min(1).max(64);

export const heartbeatSchema = z.object({
	bots: count,
	connecting: count,
	currentWave: count,
	gameVersion: str(32),
	hostname: str(128),
	locked: z.boolean().default(false),
	map: str(128),
	mission: str(128),
	playerList: z
		.array(
			z.object({
				class: z.number().int().min(0).max(9).default(0),
				sessionTime: z.number().int().min(0).max(31_536_000).default(0),
				steamId: steamIdInput,
				team: z.number().int().min(0).max(3).default(0),
			})
		)
		.max(128)
		.default([]),
	players: count,
	pluginVersion: str(32),
	slots: count,
	smVersion: str(32),
	status: str(64),
	totalWaves: count,
});

export const connectSchema = z.object({
	hostname: str(128),
	map: str(128),
	steamId: steamIdInput,
});

export const disconnectSchema = z.object({
	hostname: str(128),
	map: str(128),
	name: str(64),
	reason: str(256),
	sessionTime: z.number().int().min(0).max(31_536_000).default(0),
	steamId: steamIdInput,
});

export const playtimeSchema = z.object({
	blu: z.number().int().min(0).max(86_400).default(0),
	red: z.number().int().min(0).max(86_400).default(0),
	spectator: z.number().int().min(0).max(86_400).default(0),
	steamId: steamIdInput,
});

export const seedSchema = z.object({ steamId: steamIdInput });

export const rconAckSchema = z.object({ response: z.string().max(16_000) });

const byServer = {
	by: (c: { get: (k: "gameServer") => GameServerCtx }) =>
		`gs:${String(c.get("gameServer")._id)}`,
	store: "memory" as const,
};

/**
 * The legacy player-history writes (`/connect`, `/disconnect`, `/playtime`)
 * take any steamId without presence: only official servers may use them,
 * rate limited per server (game API v1 has no such routes).
 */
const legacyPlayerWrites = createMiddleware<GameEnv>(async (c, next) => {
	if (gameServer(c).trust !== "official") {
		throw new HttpError(
			403,
			"FORBIDDEN_CAPABILITY",
			"Only official servers may write player history"
		);
	}
	await next();
});
const legacyPlayerLimit = rateLimit({
	...byServer,
	key: "servers.game.players",
	max: 240,
	windowMs: 60_000,
});

export const gameRoutes = new Hono<GameEnv>()
	// Same per-server `gs_` token as the Game API v1 (`routes/game/auth.ts`).
	.use(
		documentAuth({ role: "game-server", schemes: ["gameServer"] }),
		requireGameServer
	)
	.use("/connect", legacyPlayerWrites, legacyPlayerLimit)
	.use("/disconnect", legacyPlayerWrites, legacyPlayerLimit)
	.use("/playtime", legacyPlayerWrites, legacyPlayerLimit)
	/** POST /heartbeat — status snapshot (+ players). Plugin sends ~1/min. */
	.post(
		"/heartbeat",
		rateLimit({
			...byServer,
			key: "servers.game.heartbeat",
			max: 12,
			windowMs: 60_000,
		}),
		validate("json", heartbeatSchema),
		async (c) => {
			const server = gameServer(c);
			return c.json(await recordHeartbeat(server._id, c.req.valid("json")));
		}
	)
	/** POST /connect — player joined (legacy `connect`). */
	.post(
		"/connect",
		describe({ status: 201 }),
		validate("json", connectSchema),
		async (c) => {
			const id = await recordConnect(gameServer(c), c.req.valid("json"));
			if (!id) {
				throw new HttpError(400, "INVALID_STEAMID", "Invalid steamId");
			}
			return c.json({ id }, 201);
		}
	)
	/** POST /disconnect — player left (legacy `disconnect`). */
	.post(
		"/disconnect",
		describe({ status: 201 }),
		validate("json", disconnectSchema),
		async (c) => {
			const id = await recordDisconnect(gameServer(c), c.req.valid("json"));
			if (!id) {
				throw new HttpError(400, "INVALID_STEAMID", "Invalid steamId");
			}
			return c.json({ id }, 201);
		}
	)
	/** POST /playtime — add seconds played per team (legacy `mostactive`). */
	.post("/playtime", validate("json", playtimeSchema), async (c) => {
		const result = await addPlaytime(c.req.valid("json"));
		if (!result) {
			throw new HttpError(400, "INVALID_STEAMID", "Invalid steamId");
		}
		return c.json(result);
	})
	/** POST /seed — "looking for players" request from a player (!seed). */
	.post(
		"/seed",
		describe({ status: 201 }),
		validate("json", seedSchema),
		async (c) => {
			const result = await createSeed(
				gameServer(c)._id,
				c.req.valid("json").steamId
			);
			if (!result.ok) {
				throw new HttpError(
					result.reason === "COOLDOWN" ? 429 : 400,
					result.reason,
					result.reason === "COOLDOWN"
						? "A seed request was sent recently"
						: "Invalid steamId"
				);
			}
			return c.json({ id: result.id }, 201);
		}
	)
	/**
	 * POST /rcon/claim — claim queued commands for this server (marks them
	 * issued). Delivery is at-most-once on purpose: re-sending an unacknowledged
	 * staff command could run it twice (e.g. a double item grant).
	 */
	.post("/rcon/claim", async (c) =>
		c.json({ items: await claimRconCommands(gameServer(c)._id) })
	)
	/**
	 * GET /rcon — deprecated alias of POST /rcon/claim kept for the deployed
	 * plugin. It mutates state, so it is marked uncacheable and deprecated.
	 */
	.get("/rcon", async (c) => {
		c.header("Cache-Control", "no-store");
		c.header("Deprecation", "true");
		c.header("Link", '</api/servers/game/rcon/claim>; rel="successor-version"');
		return c.json({ items: await claimRconCommands(gameServer(c)._id) });
	})
	/** POST /rcon/:id — store the console response of a claimed command. */
	.post(
		"/rcon/:id",
		validate("param", z.object({ id: objectId })),
		validate("json", rconAckSchema),
		async (c) => {
			const ok = await ackRconCommand(
				gameServer(c)._id,
				c.req.valid("param").id,
				c.req.valid("json").response
			);
			if (!ok) {
				throw notFound("Command not found or already acknowledged");
			}
			return c.json({ ok: true });
		}
	)
	/** GET /news — in-game news feed currently active. */
	.get("/news", async (c) =>
		c.json({ items: (await activeNews()).map(toServerNewsDto) })
	)
	/** GET /version — plugin build the server should run (legacy `updates`). */
	.get("/version", async (c) => c.json(await getGameVersion()));
