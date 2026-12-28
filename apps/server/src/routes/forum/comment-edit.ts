// PATCH /comments/:id (#908): the author or an admin edits a forum comment.
// Mounted on /api/forum next to ../forum.ts.
import { editedCommentSchema } from "@hype/contracts/revisions";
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
import { staffActorOf } from "../../lib/staff-audit";
import { editComment } from "../../services/forum/comment-edit";
import { idParam, wholeText } from "./shared";

export const forumCommentEditRoutes = new Hono<AppEnv>().patch(
	"/comments/:id",
	describe({
		errors: [{ code: "FORBIDDEN", status: 403 }],
		response: editedCommentSchema,
		summary: "Edit a forum comment (its author, or an admin)",
		tags: ["forum"],
	}),
	requireUser,
	rateLimit({ key: "forum.comment.edit", max: 20, windowMs: 60_000 }),
	idempotent({ required: false }),
	validate("param", idParam),
	validate("json", z.object({ content: wholeText(10_000) })),
	async (c) => {
		const user = currentUser(c);
		const viewer = {
			id: user.id,
			role: user.role ?? "user",
			steamId: c.get("profile")?.steamId ?? null,
		};
		return c.json({
			comment: await editComment(
				viewer,
				c.req.valid("param").id,
				c.req.valid("json").content,
				staffActorOf(c)
			),
		});
	}
);
