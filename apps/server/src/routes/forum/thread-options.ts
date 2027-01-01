// PATCH /threads/:id/options (#6345): what a thread's author changes from its
// menu without editing its text. Mounted on /api/forum next to ../forum.ts.
import { threadOptionsSchema } from "@hype/contracts/reactions";
import { Hono } from "hono";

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
import { setThreadOptions } from "../../services/forum/thread-options";
import { idParam } from "./shared";

export const forumThreadOptionRoutes = new Hono<AppEnv>().patch(
	"/threads/:id/options",
	describe({
		errors: [
			{ code: "FORBIDDEN", status: 403 },
			{ code: "THREAD_ARCHIVED", status: 403 },
			{ code: "THREAD_LOCKED", status: 403 },
			{ code: "THREAD_NOT_FOUND", status: 404 },
		],
		response: threadOptionsSchema,
		summary: "Turn reactions on a thread and its replies off or on",
		tags: ["forum"],
	}),
	requireUser,
	rateLimit({ key: "forum.thread.edit", max: 20, windowMs: 600_000 }),
	idempotent({ required: false }),
	validate("param", idParam),
	validate("json", threadOptionsSchema),
	async (c) => {
		const user = currentUser(c);
		return c.json(
			await setThreadOptions(
				{
					id: user.id,
					role: user.role ?? "user",
					steamId: c.get("profile")?.steamId ?? null,
				},
				c.req.valid("param").id,
				c.req.valid("json"),
				staffActorOf(c)
			)
		);
	}
);
