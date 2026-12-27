// "Challenge now" (titantf/titan#1894): a player asks for a mission, or for a
// place where a contract counts. The site finds a server that has it on, or
// changes an empty one to it, keeps it for the player and connects them the
// way the server queue does (./server-queue.ts).
//
// GET  /api/servers/challenge          -> ChallengeState (read only)
// GET  /api/servers/challenge/targets  -> ChallengeTargets (what can be asked)
// POST /api/servers/challenge          { pings, target, title } -> ChallengeState
// POST /api/servers/challenge/check    -> ChallengeState (keeps it going)
// POST /api/servers/challenge/leave    -> { ok: true }
import { z } from "zod";

import {
	CHALLENGE_PINGS_MAX,
	CHALLENGE_TITLE_MAX,
} from "./challenge-now-limits";
import { INTERESTED_TARGET_MAX } from "./interested-limits";
import { PLACE_NAME_MAX, PLACE_RULES_MAX } from "./law-fit";
import { serverQueueMatchSchema } from "./server-queue";

export * from "./challenge-now-limits";

/** Map and popfile names, without a path. */
const placeName = z
	.string()
	.max(PLACE_NAME_MAX)
	.regex(/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/);
const ruleText = z.string().min(1).max(PLACE_NAME_MAX);
const mapRule = z.object({
	caseSensitive: z.boolean().optional(),
	match: z.enum(["contains", "exact"]),
	pattern: z.string().max(PLACE_NAME_MAX),
});
const mapRules = z.array(mapRule).max(PLACE_RULES_MAX);
const modeRules = z.array(ruleText).max(PLACE_RULES_MAX);

export const challengeTargetSchema = z.discriminatedUnion("kind", [
	z.object({
		kind: z.literal("mission"),
		map: placeName,
		/** Popfile name without ".pop"; a map's own mission has the map's name. */
		mission: placeName,
	}),
	z.object({
		gamemodes: z.object({ any: modeRules, none: modeRules }),
		kind: z.literal("rule"),
		maps: z.object({ any: mapRules, none: mapRules }),
	}),
]);
export type ChallengeTarget = z.infer<typeof challengeTargetSchema>;

export const challengeInputSchema = z.object({
	/** The player's own ping to servers, in ms by server id. */
	pings: z
		.record(z.string().regex(/^[0-9a-f]{24}$/), z.number().min(0).max(5000))
		.refine((pings) => Object.keys(pings).length <= CHALLENGE_PINGS_MAX)
		.default({}),
	target: challengeTargetSchema,
	/** The mission's or contract's name. Only the player and their party see it. */
	title: z.string().trim().min(1).max(CHALLENGE_TITLE_MAX),
	/**
	 * What they want to play by it, an `interestedKey` (./interested.ts): a map,
	 * a contract or a record. Without it a mission is wanted as that mission.
	 */
	wants: z.string().max(INTERESTED_TARGET_MAX).optional(),
});
export type ChallengeInput = z.input<typeof challengeInputSchema>;

export const challengeStateSchema = z.object({
	/** ISO time of the press; null when nothing was asked for. */
	joinedAt: z.string().nullable(),
	/** Place in line while waiting, 1 is next; else 0. */
	line: z.number().int().nonnegative(),
	/** The map picked for them; "" while waiting. */
	map: z.string(),
	/** Set for `ready`, `arrived` and `expired`. */
	match: serverQueueMatchSchema.nullable(),
	/** The server picked for them; "" while waiting. */
	server: z.string(),
	/**
	 * idle: nothing asked for. waiting: no server is free. changing: the server
	 * loads the map and mission. ready: go to `match`. arrived: the player is
	 * on the server. expired: nobody came in time. failed: servers did not load
	 * it. The last three are said once; the request is over.
	 */
	state: z.enum([
		"idle",
		"waiting",
		"changing",
		"ready",
		"arrived",
		"expired",
		"failed",
	]),
	target: challengeTargetSchema.nullable(),
	title: z.string(),
});
export type ChallengeState = z.infer<typeof challengeStateSchema>;

export const challengeTargetsSchema = z.object({
	/** Missions by map, lower case; every map that plays missions is in it. */
	missions: z.record(z.string(), z.array(z.string())),
	/** False while staff have it switched off. */
	on: z.boolean(),
	/** The maps of the servers that are up, by the game modes that run there. */
	places: z.array(
		z.object({ maps: z.array(z.string()), modes: z.array(z.string()) })
	),
	/** Where the player's browser times each server. */
	servers: z.array(
		z.object({ id: z.string(), pingUrl: z.string(), region: z.string() })
	),
});
export type ChallengeTargets = z.infer<typeof challengeTargetsSchema>;
