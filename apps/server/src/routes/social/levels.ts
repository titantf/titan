// GET /api/social/levels?ids=...: the career level, role badge, Contributor
// mark, guild tag and worn flair of players, for the pages whose own data has none.
// One request for many players.
import { flairLoadoutSchema } from "@hype/contracts/flair";
import { guildTagRefSchema } from "@hype/contracts/guilds";
import { LEVEL_TAGS_MAX } from "@hype/contracts/social-limits";
import { steamId64Schema } from "@hype/contracts/tf2-shared/ids";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, cacheFor, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { levelTags } from "../../services/social/level-tags";

/** 17 digits and a comma for each id. */
const MAX_LENGTH = LEVEL_TAGS_MAX * 18;

export const levelRoutes = new Hono<AppEnv>().get(
	"/",
	describe({
		response: z.object({
			levels: z.record(
				z.string(),
				z.object({
					badge: z.enum(["root", "admin", "mod", "plus"]).optional(),
					contributor: z
						.object({
							repos: z.array(
								z.object({ commits: z.number(), repo: z.string() })
							),
						})
						.optional(),
					flair: flairLoadoutSchema.optional(),
					guild: guildTagRefSchema.optional(),
					level: z.number(),
					plus: z.boolean().optional(),
					rebirths: z.number().optional(),
				})
			),
		}),
		summary: `Career level, rebirths, role badge, Contributor mark, guild tag and worn flair by SteamID64, for up to ${LEVEL_TAGS_MAX} players (comma-separated); players without a profile are left out`,
		tags: ["social"],
	}),
	validate(
		"query",
		z.object({
			ids: z
				.string()
				.max(MAX_LENGTH)
				.default("")
				.transform((s) => s.split(",").filter(Boolean))
				.pipe(z.array(steamId64Schema).max(LEVEL_TAGS_MAX)),
		})
	),
	async (c) => {
		// Each set of ids is kept on its own, so not for long (level-tags.ts).
		cacheFor(c, 30, { staleWhileRevalidate: 0 });
		return c.json(await levelTags(c.req.valid("query").ids));
	}
);
