// PUT /threads/:id/answer (#1238): the thread's author or staff mark one reply
// as the answer, or none. Mounted on /api/forum next to ../forum.ts.
import type { ThreadAnswerResponse } from "@hype/contracts/forum";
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
import { setAnswer } from "../../services/forum/answer";
import { idParam, PUBLIC_ID_RE } from "./shared";

/** The reply marked as the answer, like every forum comment; null: none is. */
const answerSchema = z.object({
	answer: z
		.looseObject({
			createdAt: z.string(),
			html: z.string(),
			id: z.string(),
		})
		.nullable(),
});

export const forumAnswerRoutes = new Hono<AppEnv>().put(
	"/threads/:id/answer",
	describe({
		errors: [
			{ code: "FORBIDDEN", status: 403 },
			{ code: "THREAD_ARCHIVED", status: 403 },
			{ code: "THREAD_LOCKED", status: 403 },
			{ code: "COMMENT_NOT_FOUND", status: 404 },
		],
		response: answerSchema,
		summary: "Mark a reply as the thread's answer, or none (author or staff)",
		tags: ["forum"],
	}),
	requireUser,
	rateLimit({ key: "forum.answer", max: 20, windowMs: 60_000 }),
	idempotent({ required: false }),
	validate("param", idParam),
	validate(
		"json",
		z.object({ commentId: z.string().regex(PUBLIC_ID_RE).nullable() })
	),
	async (c) => {
		const user = currentUser(c);
		const result: ThreadAnswerResponse = await setAnswer(
			{
				id: user.id,
				role: user.role ?? "user",
				steamId: c.get("profile")?.steamId ?? null,
			},
			c.req.valid("param").id,
			c.req.valid("json").commentId,
			staffActorOf(c)
		);
		return c.json(result);
	}
);
