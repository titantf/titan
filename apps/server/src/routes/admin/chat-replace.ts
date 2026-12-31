// Chat replacements (titantf/titan#177) for staff: words that others read
// differently in chat, in game and on the website. Mounted at /api/admin by
// ../admin.ts.
//
//   GET    /chat-replace      mod  every rule, in the order they run
//   POST   /chat-replace      mod  add one
//   PUT    /chat-replace/:id  mod  edit one, switch it on or off
//   DELETE /chat-replace/:id  mod  remove one for good
import {
	chatReplaceChangeSchema,
	chatReplaceInputSchema,
	chatReplaceRuleSchema,
	chatReplaceRulesSchema,
} from "@hype/contracts/chat-replace";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	rateLimit,
	requireAccess,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	CHAT_REPLACE_CHANGED,
	createChatReplaceRule,
	listChatReplaceRules,
	removeChatReplaceRule,
	updateChatReplaceRule,
} from "../../services/chat/replace";
import { actorOf, idParam } from "./shared";

const writeLimit = rateLimit({
	key: "admin.chat-replace.write",
	max: 60,
	store: "memory",
	windowMs: 60_000,
});

const notFoundError = { code: "NOT_FOUND", status: 404 } as const;
const conflictError = { code: "CONFLICT", status: 409 } as const;

export const chatReplaceAdminRoutes = new Hono<AppEnv>()
	.get(
		"/chat-replace",
		describe({
			response: chatReplaceRulesSchema,
			summary: "Every chat replacement, in the order they run",
		}),
		requireAccess("chatReplace"),
		async (c) => c.json({ items: await listChatReplaceRules() })
	)
	.post(
		"/chat-replace",
		describe({
			errors: [conflictError],
			response: chatReplaceRuleSchema,
			status: 201,
			summary: "Add a chat replacement",
		}),
		requireAccess("chatReplace"),
		writeLimit,
		idempotent(),
		validate("json", chatReplaceInputSchema),
		async (c) =>
			c.json(await createChatReplaceRule(actorOf(c), c.req.valid("json")), 201)
	)
	.put(
		"/chat-replace/:id",
		describe({
			description:
				"Only what is sent changes. With `version` (the rule's `updatedAt`) a rule that somebody changed since is left alone.",
			errors: [notFoundError, conflictError, CHAT_REPLACE_CHANGED],
			response: chatReplaceRuleSchema,
			summary: "Change a chat replacement, or switch it on or off",
		}),
		requireAccess("chatReplace"),
		writeLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", chatReplaceChangeSchema),
		async (c) =>
			c.json(
				await updateChatReplaceRule(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json")
				)
			)
	)
	.delete(
		"/chat-replace/:id",
		describe({
			errors: [notFoundError],
			response: z.object({ ok: z.literal(true) }),
			summary: "Remove a chat replacement for good",
		}),
		requireAccess("chatReplace"),
		writeLimit,
		idempotent(),
		validate("param", idParam),
		async (c) => {
			await removeChatReplaceRule(actorOf(c), c.req.valid("param").id);
			return c.json({ ok: true as const });
		}
	);
