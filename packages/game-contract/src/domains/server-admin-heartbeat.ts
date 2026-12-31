// Domain contract: server-admin, what a game server's `server.heartbeat`
// carries (the event itself is in server-admin.ts).
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { optionalText, ScoreboardScore, SteamId64 } from "../common";

const count = z.number().int().min(0).max(1000).default(0);

export const HeartbeatPlayer = z
	.object({
		/** AFK in the game right now (#200); older plugins omit it. */
		afk: z.boolean().optional(),
		class: z.number().int().min(0).max(9).default(0),
		/** Display name (plugins from Dec 2026; older ones omit it). */
		name: optionalText(64),
		score: ScoreboardScore,
		sessionTime: z.number().int().min(0).max(31_536_000).default(0),
		steamId: SteamId64,
		team: z.number().int().min(0).max(3).default(0),
	})
	.strict();

/**
 * titan-api's outbox health (`TitanAPI_GetOutboxStats`), optional for older
 * plugins: rows waiting, age of the oldest one, rows dead-lettered (dropped
 * locally: expired, overflow, merged…) in the last 24 h and the breaker state.
 */
export const HeartbeatOutbox = z
	.object({
		breaker: z.enum(["online", "degraded", "misconfigured"]).default("online"),
		deadLetter24h: z.number().int().min(0).max(10_000_000).default(0),
		depth: z.number().int().min(0).max(10_000_000).default(0),
		oldestAgeS: z.number().int().min(0).max(31_536_000).default(0),
	})
	.strict();

const edicts = z.number().int().min(0).max(100_000);

/**
 * Entity slots (edicts) of the game server (#410), optional for older plugins:
 * in use at the heartbeat, the most in use since the last one, and the
 * engine's limit (the server crashes when it runs out).
 */
export const HeartbeatEntities = z
	.object({ count: edicts, limit: edicts.min(1), peak: edicts })
	.strict();

/**
 * How the game server's process last ended (#412), as crash-capture.sh wrote
 * it on the server: `clean` is a planned stop. Absent on hosts without it.
 */
export const HeartbeatLastExit = z
	.object({
		/** Unix seconds. */
		at: z.number().int().min(0).max(4_102_444_800),
		clean: z.boolean(),
	})
	.strict();

export const ServerHeartbeatPayload = z
	.object({
		bots: count,
		connecting: count,
		currentWave: count,
		entities: HeartbeatEntities.optional(),
		gameVersion: optionalText(32),
		/**
		 * Real players on the server who are not in `players`: our own account
		 * that stands there as a target (#1950). Older plugins omit it.
		 */
		hidden: z.number().int().min(0).max(1000).optional(),
		hostname: optionalText(128),
		lastExit: HeartbeatLastExit.optional(),
		locked: z.boolean().default(false),
		map: optionalText(128),
		mission: optionalText(128),
		outbox: HeartbeatOutbox.optional(),
		playerList: z.array(HeartbeatPlayer).max(101).default([]),
		players: count,
		pluginVersion: optionalText(32),
		/** Last free slots kept for Titan+ and staff (#1479); older plugins omit it. */
		reserved: z.number().int().min(0).max(1000).optional(),
		slots: count,
		smVersion: optionalText(32),
		/** "In Round" | "In Wave" | "Waiting" | "Setup" (legacy free text). */
		status: optionalText(64),
		totalWaves: count,
		/** Seconds the game server's process has run (map changes do not reset it). */
		uptimeS: z.number().int().min(0).max(315_360_000).optional(),
	})
	.strict();
