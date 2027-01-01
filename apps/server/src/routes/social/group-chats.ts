// The chat of a guild, and groups of players (#1964). `:chat` is "guild" for
// the chat of the player's own guild, or the id of a group. Every route
// starts by opening that chat for the signed-in player
// (services/social/groups/access.ts): whoever is not in it, staff too, gets
// 404 CHAT_NOT_FOUND, as for a chat that does not exist.
//
//   GET    /group-chats                          my guild's chat, groups, invites
//   POST   /group-chats                          start a group
//   GET    /group-chats/:chat                    its messages, newest first
//   PATCH  /group-chats/:chat                    name and picture (groups)
//   POST   /group-chats/:chat/messages           send (Idempotency-Key)
//   DELETE /group-chats/:chat/messages/:id       remove a message for everyone
//   GET    /group-chats/:chat/messages/:id/reads who read a message of mine
//   PUT    /group-chats/:chat/read               seen up to this message
//   GET    /group-chats/:chat/typing             who is writing now
//   POST   /group-chats/:chat/typing             I am writing
//
// Who is in a chat, invites and mute: ./group-chat-members.ts.
import {
	createGroupChatSchema,
	editGroupChatSchema,
	GROUP_MESSAGES_PER_MINUTE,
	groupChatDoneSchema,
	groupChatListSchema,
	groupChatSchema,
	groupMessageReadsSchema,
	groupPlayersAddedSchema,
	groupTypingSchema,
	sendGroupMessageQuerySchema,
	sendGroupMessageSchema,
	sentGroupMessageSchema,
} from "@hype/contracts/group-chats";
import {
	PRIVATE_MESSAGE_PAGE,
	readPrivateMessagesSchema,
} from "@hype/contracts/private-messages";
import { MAX_LIMIT } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, rateLimit, requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { createGroup, editGroup } from "../../services/social/groups/manage";
import { markChatRead, readsOf } from "../../services/social/groups/mark-read";
import { markTyping, typingIn } from "../../services/social/groups/members";
import { removeMessage } from "../../services/social/groups/moderate";
import { listChats, readChat } from "../../services/social/groups/read";
import { sendGroupMessage } from "../../services/social/groups/send";
import { assertNotBanned } from "../chat/context";
import {
	CHAT_NOT_FOUND,
	chatParam,
	DONE,
	GUILD_CHAT,
	NOT_ALLOWED,
	SILENCED,
	viewerId,
	withinAdds,
	withinNewGroups,
} from "./group-chat-context";
import { groupChatMemberRoutes } from "./group-chat-members";

const MESSAGE_NOT_FOUND = { code: "MESSAGE_NOT_FOUND", status: 404 } as const;
const PICTURE_NOT_FOUND = { code: "PICTURE_NOT_FOUND", status: 404 } as const;

const messageParam = chatParam.extend({
	id: z.string().regex(/^[a-f0-9]{24}$/u, "Invalid message id"),
});

const pageQuery = z.object({
	/** Only messages with a lower `seq`: the `nextBefore` of the last page. */
	before: z.coerce.number().int().positive().optional(),
	limit: z.coerce
		.number()
		.int()
		.min(1)
		.max(MAX_LIMIT)
		.default(PRIVATE_MESSAGE_PAGE),
});

const perMinute = (key: string, max: number) =>
	rateLimit({ key: `social.group.${key}`, max, windowMs: 60_000 });

const sendLimit = perMinute("send", GROUP_MESSAGES_PER_MINUTE);
const readLimit = perMinute("read", 120);
const typingLimit = perMinute("typing", 30);
const editLimit = perMinute("edit", 30);

export const groupChatRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			response: groupChatListSchema,
			summary: "The chat of your guild, your groups and your open invites",
			tags: ["social"],
		}),
		requireUser,
		async (c) => c.json(await listChats(viewerId(c)))
	)
	.post(
		"/",
		describe({
			errors: [
				PICTURE_NOT_FOUND,
				{ code: "GROUP_FULL", status: 409 },
				{ code: "TOO_MANY_GROUPS", status: 409 },
			],
			response: groupPlayersAddedSchema,
			status: 201,
			summary: "Start a group with players you name",
			tags: ["social"],
		}),
		requireUser,
		editLimit,
		idempotent(),
		validate("json", createGroupChatSchema),
		async (c) => {
			assertNotBanned(c);
			const me = viewerId(c);
			const input = c.req.valid("json");
			const made = await withinNewGroups(me, () =>
				withinAdds(me, input.players, () => createGroup(me, input))
			);
			return c.json(made, 201);
		}
	)
	.get(
		"/:chat",
		describe({
			errors: [CHAT_NOT_FOUND],
			response: groupChatSchema,
			summary: "The messages of a guild or group chat, newest first",
			tags: ["social"],
		}),
		requireUser,
		validate("param", chatParam),
		validate("query", pageQuery),
		async (c) =>
			c.json(
				await readChat(
					viewerId(c),
					c.req.valid("param").chat,
					c.req.valid("query")
				)
			)
	)
	.patch(
		"/:chat",
		describe({
			errors: [CHAT_NOT_FOUND, GUILD_CHAT, PICTURE_NOT_FOUND],
			response: groupChatDoneSchema,
			summary: "Change the name or picture of a group",
			tags: ["social"],
		}),
		requireUser,
		editLimit,
		idempotent(),
		validate("param", chatParam),
		validate("json", editGroupChatSchema),
		async (c) => {
			assertNotBanned(c);
			await editGroup(
				viewerId(c),
				c.req.valid("param").chat,
				c.req.valid("json")
			);
			return c.json(DONE);
		}
	)
	.post(
		"/:chat/messages",
		describe({
			errors: [CHAT_NOT_FOUND, SILENCED],
			response: sentGroupMessageSchema,
			summary: "Send a message to a guild or group chat",
			tags: ["social"],
		}),
		requireUser,
		sendLimit,
		idempotent(),
		validate("param", chatParam),
		validate("query", sendGroupMessageQuerySchema),
		validate("json", sendGroupMessageSchema),
		async (c) => {
			assertNotBanned(c);
			const { mentions, text } = c.req.valid("json");
			return c.json(
				await sendGroupMessage(
					viewerId(c),
					c.req.valid("param").chat,
					text,
					mentions,
					c.req.valid("query").chatId
				)
			);
		}
	)
	.delete(
		"/:chat/messages/:id",
		describe({
			errors: [CHAT_NOT_FOUND, MESSAGE_NOT_FOUND, NOT_ALLOWED],
			response: groupChatDoneSchema,
			summary: "Remove a message from a guild or group chat for everyone",
			tags: ["social"],
		}),
		requireUser,
		editLimit,
		idempotent(),
		validate("param", messageParam),
		async (c) => {
			const { chat, id } = c.req.valid("param");
			await removeMessage(viewerId(c), chat, id);
			return c.json(DONE);
		}
	)
	.get(
		"/:chat/messages/:id/reads",
		describe({
			errors: [
				CHAT_NOT_FOUND,
				MESSAGE_NOT_FOUND,
				NOT_ALLOWED,
				{ code: "READ_TICKS_OFF", status: 403 },
			],
			response: groupMessageReadsSchema,
			summary: "Who read a message of yours, and when",
			tags: ["social"],
		}),
		requireUser,
		validate("param", messageParam),
		async (c) => {
			const { chat, id } = c.req.valid("param");
			return c.json(await readsOf(viewerId(c), chat, id));
		}
	)
	.put(
		"/:chat/read",
		describe({
			errors: [CHAT_NOT_FOUND],
			response: groupChatDoneSchema,
			summary: "Mark a guild or group chat as read up to a message",
			tags: ["social"],
		}),
		requireUser,
		readLimit,
		idempotent(),
		validate("param", chatParam),
		validate("json", readPrivateMessagesSchema),
		async (c) => {
			await markChatRead(
				viewerId(c),
				c.req.valid("param").chat,
				c.req.valid("json").seq
			);
			return c.json(DONE);
		}
	)
	.get(
		"/:chat/typing",
		describe({
			errors: [CHAT_NOT_FOUND],
			response: groupTypingSchema,
			summary: "Who else is writing in a guild or group chat now",
			tags: ["social"],
		}),
		requireUser,
		validate("param", chatParam),
		async (c) => c.json(await typingIn(viewerId(c), c.req.valid("param").chat))
	)
	.post(
		"/:chat/typing",
		describe({
			errors: [CHAT_NOT_FOUND, SILENCED],
			response: groupChatDoneSchema,
			summary: "Tell a guild or group chat that you are writing",
			tags: ["social"],
		}),
		requireUser,
		typingLimit,
		idempotent(),
		validate("param", chatParam),
		async (c) => {
			assertNotBanned(c);
			await markTyping(viewerId(c), c.req.valid("param").chat);
			return c.json(DONE);
		}
	)
	.route("/", groupChatMemberRoutes);
