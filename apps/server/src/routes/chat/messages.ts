// Cross-server chat: channels, history / polling and posting.
//
//   GET    /channels?q=                      channel list (legacy load_chatlist.php)
//   GET    /channels/:channel                open a channel (legacy load_chat.php)
//   GET    /messages?channel&after|before    poll / history (legacy load_chat_history.php)
//   POST   /messages {channel, message, mentions?}  post (legacy chat_post.php)
//   DELETE /messages/:id                     moderation

import {
	CHAT_MESSAGE_MAX,
	channelSchema,
	postMessageBodySchema,
} from "@hype/contracts/chat";
import { isoDateTimeSchema } from "@hype/contracts/dates";
import { cutText } from "@hype/game-contract";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	objectId,
	rateLimit,
	requireRole,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { normaliseChatMessage } from "../../services/chat/format";
import {
	deleteMessage,
	listChannels,
	listMessages,
	openChannel,
	postMessage,
} from "../../services/chat/messages";
import { actorOf, assertNotBanned, idParam, ok } from "./context";

const tags = ["chat"];

const messagesQuery = z
	.object({
		after: objectId.optional(),
		before: objectId.optional(),
		channel: channelSchema,
		eventsAfter: isoDateTimeSchema.optional(),
		limit: z.coerce.number().int().min(1).max(50).optional(),
	})
	.refine((q) => !(q.after && q.before), "Use either after or before");

export const messageRoutes = new Hono<AppEnv>()
	.get(
		"/channels",
		describe({ summary: "Chat channel list", tags }),
		requireUser,
		validate("query", z.object({ q: z.string().max(100).default("") })),
		async (c) => c.json(await listChannels(c.req.valid("query").q, actorOf(c)))
	)
	.get(
		"/channels/:channel",
		describe({ summary: "Open a channel (last 100 messages)", tags }),
		requireUser,
		validate("param", z.object({ channel: channelSchema })),
		async (c) =>
			c.json(await openChannel(c.req.valid("param").channel, actorOf(c)))
	)
	.get(
		"/messages",
		describe({ summary: "Poll new messages or page back in history", tags }),
		requireUser,
		validate("query", messagesQuery),
		async (c) => {
			const { channel, ...query } = c.req.valid("query");
			return c.json(await listMessages(channel, query, actorOf(c)));
		}
	)
	.post(
		"/messages",
		describe({ status: 201, summary: "Post a chat message", tags }),
		requireUser,
		rateLimit({ key: "chat.post", max: 8, windowMs: 10_000 }),
		idempotent(),
		validate("json", postMessageBodySchema),
		async (c) => {
			assertNotBanned(c);
			const { channel, mentions, message } = c.req.valid("json");
			const text = cutText(normaliseChatMessage(message), CHAT_MESSAGE_MAX);
			return c.json(
				await postMessage(actorOf(c), channel, text, mentions),
				201
			);
		}
	)
	.delete(
		"/messages/:id",
		describe({ summary: "Delete a chat message (moderators)", tags }),
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		async (c) => {
			await deleteMessage(c.req.valid("param").id);
			return c.json(ok);
		}
	);
