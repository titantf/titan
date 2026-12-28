// The Deathrun records (#4164). Mounted on /api/stats/leaderboards by
// ../stats.ts; the same list of one player is GET
// /api/social/profiles/:steamId/deathrun (../social/profiles.ts). The schemas
// document the wire shapes of @hype/contracts/deathrun.
import {
	DEATHRUN_GROUPS,
	DEATHRUN_RUNS,
	DEATHRUN_SORTS,
	type DeathrunGroup,
	type DeathrunRuns,
	type DeathrunSort,
} from "@hype/contracts/deathrun";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, objectId, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import {
	type DeathrunWanted,
	deathrunRecords,
} from "../../services/stats/deathrun-records";
import { assertPublicRuns } from "../../services/stats/runner-search";
import { withTeamTags } from "./mission-runs-read";
import { missionFile, missionPlayer } from "./mission-schemas";
import { publicCache, SCOPE_ERRORS } from "./shared";

const STEAMID64_RE = /^\d{17}$/;

/** The keys of an object of words, for `z.enum`. */
const keysOf = <T extends string>(words: Record<T, string>) =>
	Object.keys(words) as [T, ...T[]];

const group = z.enum(keysOf<DeathrunGroup>(DEATHRUN_GROUPS));
const runs = z.enum(keysOf<DeathrunRuns>(DEATHRUN_RUNS));

export const deathrunQuery = z.object({
	group: group.optional().describe("How strong the weapons were"),
	map: missionFile.optional().describe("Map name"),
	page: z.coerce.number().int().min(1).max(1000).optional(),
	player: z
		.string()
		.regex(STEAMID64_RE, "Invalid SteamID64")
		.optional()
		.describe("The SteamID64 of a player: only their times"),
	q: z
		.string()
		.trim()
		.max(100)
		.optional()
		.describe("The start of a player's name, a SteamID64, or words of a map"),
	runs: runs
		.optional()
		.describe("With a player as Death, or free runs; without it both"),
	server: objectId.optional().describe("A server's id, as in `servers`"),
	sort: z
		.enum(keysOf<DeathrunSort>(DEATHRUN_SORTS))
		.optional()
		.describe("Without it the fastest first on one `map`, else the newest"),
});

export const deathrunResponse = z.object({
	items: z.array(
		z.object({
			date: z.string().describe("ISO time of the finish"),
			finishes: z
				.number()
				.describe("How often they finished this map like this"),
			group,
			map: z.string(),
			ms: z.number(),
			player: missionPlayer.shape.player,
			rank: z
				.number()
				.describe(
					"Place on this map, with these weapons and this kind of run; equal times share one"
				),
			runs,
			server: z
				.object({
					id: z
						.string()
						.nullable()
						.describe("Of its page /servers/{id}; null when it has none"),
					name: z.string(),
				})
				.nullable(),
			steamId: z.string(),
		})
	),
	maps: z
		.array(z.string())
		.describe("Every map with a time, of the `player` when given"),
	page: z.number(),
	pages: z.number(),
	servers: z
		.array(z.object({ id: z.string(), name: z.string() }))
		.describe("Every server with a time"),
	total: z.number(),
});

export const readDeathrun = (wanted: DeathrunWanted) =>
	deathrunRecords(wanted, withTeamTags);

export const deathrunRoutes = new Hono<AppEnv>()
	/** GET /deathrun?map=dr_woods_b5&group=x1000&runs=normal */
	.get(
		"/deathrun",
		describe({
			description:
				"The best time of each player on each Deathrun map, 25 on a page; a page after the last one is the last one. Every weapon group and kind of run has times of its own: `runs` is `normal` with a player as Death, and `free` for free runs and rounds without one. `player` is a 403 for a private profile, which `q` does not find either. `maps` and `servers` are what can be picked.",
			errors: [...SCOPE_ERRORS, { code: "FORBIDDEN", status: 403 }],
			response: deathrunResponse,
			summary: "Fastest runners of the Deathrun maps",
			tags: ["stats"],
		}),
		validate("query", deathrunQuery),
		async (c) => {
			const query = c.req.valid("query");
			if (query.player) {
				await assertPublicRuns(query.player);
			}
			const body = await readDeathrun(query);
			publicCache(c);
			return c.json(body);
		}
	);
