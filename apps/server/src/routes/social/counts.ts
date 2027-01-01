// GET /api/social/counts?ids=...: the likes and comments of posts and comments
// right now, for the ones on a reader's screen in one request (#1567). A live
// hint names what moved; the numbers come from here.
import { reactionGroupSchema } from "@hype/contracts/reactions";
import { POST_COUNTS_MAX } from "@hype/contracts/social-limits";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { readCounts } from "../../services/social/live-counts";
import { viewerOf } from "./context";

const POST_ID = /^[a-f\d]{24}$/;
/** 24 characters and a comma for each id. */
const MAX_LENGTH = POST_COUNTS_MAX * 25;

export const countRoutes = new Hono<AppEnv>().get(
	"/",
	describe({
		response: z.object({
			items: z.array(
				z.object({
					commentCount: z.number(),
					id: z.string(),
					likeCount: z.number(),
					reactions: z.array(reactionGroupSchema).optional(),
				})
			),
		}),
		summary: `Likes, comment counts and reactions now, for up to ${POST_COUNTS_MAX} posts and comments (comma-separated ids); those the viewer may not read are left out`,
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
				.pipe(z.array(z.string().regex(POST_ID)).max(POST_COUNTS_MAX)),
		})
	),
	async (c) =>
		c.json({ items: await readCounts(c.req.valid("query").ids, viewerOf(c)) })
);
