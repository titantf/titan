// Canonical v1 paths of the pre-existing game-plugin endpoints (ARCHITECTURE.md
// §8). `/api/servers/game/*` stays as the deprecated alias; both use the same
// token (incl. rotation grace) and the same service functions.

import {
	isIndividualSteamId64,
	RconClaimQuerySchema,
	RconClaimResponseSchema,
} from "@hype/game-contract";
import { Hono } from "hono";
import { z } from "zod";
import { HttpError, notFound, objectId, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { touchPresenceBySteamIds } from "../../services/game/core/presence";
import { holdRcon } from "../../services/game/long-poll/hold";
import { liveFeedState } from "../../services/live/runtime";
import {
	ackRconCommand,
	activeNews,
	createSeed,
	getGameVersion,
	recordHeartbeat,
} from "../../services/servers/game";
import { heartbeatSchema, rconAckSchema, seedSchema } from "../servers/game";
import type { GameEnv } from "./auth";
import {
	defaultLimit,
	gameServer,
	LONG_POLLS_PER_SERVER,
	longPollSlots,
	perServerLimit,
} from "./auth";

/** Never store a server token echoed by a console command (§8). */
const TOKEN_RE = /gs_[A-Za-z0-9_-]{20,}/gu;

export const redactTokens = (text: string) =>
	text.replace(TOKEN_RE, "gs_[redacted]");

export const aliasRoutes = new Hono<GameEnv>()
	.post(
		"/heartbeat",
		perServerLimit("game.heartbeat", 12),
		validate("json", heartbeatSchema),
		async (c) => {
			const server = gameServer(c);
			const input = c.req.valid("json");
			const now = new Date();
			const result = await recordHeartbeat(server._id, input, now);
			// v1: the heartbeat also keeps the players' sessions alive (§5.4).
			const steamIds = input.playerList
				.map((p) => p.steamId)
				.filter(isIndividualSteamId64);
			await touchPresenceBySteamIds(server._id, steamIds, now);
			return c.json(result);
		}
	)
	.post(
		"/seed",
		describe({ status: 201 }),
		defaultLimit,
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
	.get(
		"/rcon",
		describe({
			description:
				"With `?wait=<seconds>` the call is held until a command is queued for this server, or for `wait` seconds. A command is claimed as it is answered. `wait` in the answer is the accepted `?wait=`.",
			response: RconClaimResponseSchema,
			summary: "Claim queued console commands (long-poll)",
		}),
		perServerLimit("game.rcon", 120),
		longPollSlots("rcon", LONG_POLLS_PER_SERVER),
		validate("query", RconClaimQuerySchema),
		async (c) =>
			c.json(
				await holdRcon(gameServer(c)._id, {
					live: () => liveFeedState() === "live",
					signal: c.req.raw.signal,
					wait: c.req.valid("query").wait,
				})
			)
	)
	.post(
		"/rcon/:id",
		defaultLimit,
		validate("param", z.object({ id: objectId })),
		validate("json", rconAckSchema),
		async (c) => {
			const ok = await ackRconCommand(
				gameServer(c)._id,
				c.req.valid("param").id,
				redactTokens(c.req.valid("json").response)
			);
			if (!ok) {
				throw notFound("Command not found or already acknowledged");
			}
			return c.json({ ok: true });
		}
	)
	.get("/news", defaultLimit, async (c) =>
		c.json({ items: await activeNews() })
	)
	.get("/version", defaultLimit, async (c) => c.json(await getGameVersion()));
// `/connect`, `/disconnect` and `/playtime` are NOT part of v1: they wrote any
// player's history and playtime with no presence, capability or daily cap.
// The v1 plugin uses session.start / session.end and playtime:* counters; the
// legacy plugin keeps them on the deprecated /api/servers/game alias
// (official servers only, rate limited).
