// PUT /comments/:id/reactions (#1235): an emote reaction on a forum reply, by
// the rules of a thread's own. Mounted on /api/forum next to ../forum.ts.
import type { ToggleReactionResponse } from "@hype/contracts/forum";
import {
	reactionBodySchema,
	reactionGroupSchema,
} from "@hype/contracts/reactions";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { setReplyReaction } from "../../services/forum/reactions";
import { idParam } from "./shared";

const reactionsSchema = z.object({
	reacted: z.boolean(),
	reactions: z.array(reactionGroupSchema),
	reward: z
		.object({
			gems: z.number(),
			kind: z.enum(["forumThread", "forumComment", "forumReact"]),
		})
		.nullable(),
});

export const forumCommentReactionRoutes = new Hono<AppEnv>().put(
	"/comments/:id/reactions",
	describe({
		errors: [
			{ code: "INVALID_EMOTE", status: 400 },
			{ code: "BLOCKED", status: 403 },
			{ code: "REACTIONS_OFF", status: 403 },
			{ code: "THREAD_ARCHIVED", status: 403 },
			{ code: "THREAD_LOCKED", status: 403 },
			{ code: "COMMENT_NOT_FOUND", status: 404 },
			{ code: "THREAD_NOT_FOUND", status: 404 },
			{ code: "TOO_MANY_REACTIONS", status: 409 },
		],
		response: reactionsSchema,
		summary:
			"Set an emote reaction on a reply on or off (adding pays the daily react reward); retry-safe",
		tags: ["forum"],
	}),
	requireUser,
	// One limit for threads and replies.
	rateLimit({ key: "forum.react", max: 30, windowMs: 60_000 }),
	idempotent({ required: false }),
	validate("param", idParam),
	validate("json", reactionBodySchema),
	async (c) => {
		const user = currentUser(c);
		const { emoteId, reacted } = c.req.valid("json");
		const result: ToggleReactionResponse = await setReplyReaction(
			{ id: user.id, name: c.get("profile")?.name || user.name },
			c.req.valid("param").id,
			emoteId,
			reacted
		);
		return c.json(result);
	}
);
