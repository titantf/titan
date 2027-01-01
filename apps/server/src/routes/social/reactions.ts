// PUT /posts/:id/reactions and /comments/:id/reactions (#6345): one emote or
// emoji of the viewer on an activity post or a comment. Mounted by ./feed.
import {
	reactionBodySchema,
	socialReactionResponseSchema,
} from "@hype/contracts/reactions";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	setCommentReaction,
	setPostReaction,
} from "../../services/social/reactions";
import { actorOf } from "./context";

const idParam = z.object({ id: objectId });

const errors = [
	{ code: "INVALID_EMOTE", status: 400 },
	{ code: "BLOCKED", status: 403 },
	{ code: "FORBIDDEN", status: 403 },
	{ code: "REACTIONS_OFF", status: 403 },
	{ code: "NOT_FOUND", status: 404 },
	{ code: "TOO_MANY_REACTIONS", status: 409 },
];

/** One limit for posts and comments, as on the forum. */
const limit = () =>
	rateLimit({ key: "social.react", max: 30, windowMs: 60_000 });

export const reactionRoutes = new Hono<AppEnv>()
	.put(
		"/posts/:id/reactions",
		describe({
			errors,
			response: socialReactionResponseSchema,
			summary: "Set your reaction on a post on or off; retry-safe",
			tags: ["social"],
		}),
		requireUser,
		limit(),
		idempotent({ required: false }),
		validate("param", idParam),
		validate("json", reactionBodySchema),
		async (c) => {
			const { emoteId, reacted } = c.req.valid("json");
			return c.json(
				await setPostReaction(
					actorOf(c),
					c.req.valid("param").id,
					emoteId,
					reacted
				)
			);
		}
	)
	.put(
		"/comments/:id/reactions",
		describe({
			errors,
			response: socialReactionResponseSchema,
			summary: "Set your reaction on a comment on or off; retry-safe",
			tags: ["social"],
		}),
		requireUser,
		limit(),
		idempotent({ required: false }),
		validate("param", idParam),
		validate("json", reactionBodySchema),
		async (c) => {
			const { emoteId, reacted } = c.req.valid("json");
			return c.json(
				await setCommentReaction(
					actorOf(c),
					c.req.valid("param").id,
					emoteId,
					reacted
				)
			);
		}
	);
