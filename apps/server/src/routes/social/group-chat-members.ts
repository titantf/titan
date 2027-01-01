// Who is in a guild or group chat (#1964), mounted by ./group-chats.ts. The
// players of a guild chat come and go with the guild: here they are only
// listed, and silenced by those who could kick them.
//
//   GET    /group-chats/:chat/members                    who is in
//   POST   /group-chats/:chat/members                    add or invite (owner)
//   DELETE /group-chats/:chat/members/:steamId           remove (owner)
//   PUT    /group-chats/:chat/members/:steamId/silenced  stop writing (guild)
//   POST   /group-chats/:chat/leave                      leave a group
//   PUT    /group-chats/:chat/muted                      my bells off or on
//   POST   /group-chats/:chat/invite/accept              join a group
//   POST   /group-chats/:chat/invite/decline             do not
import {
	addGroupPlayersSchema,
	groupChatDoneSchema,
	groupChatMembersSchema,
	groupPlayersAddedSchema,
	muteGroupChatSchema,
	silenceGroupMemberSchema,
} from "@hype/contracts/group-chats";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, rateLimit, requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { addPlayers } from "../../services/social/groups/adding";
import {
	acceptInvite,
	declineInvite,
} from "../../services/social/groups/invites";
import { leaveGroup, removePlayer } from "../../services/social/groups/leave";
import { muteChat } from "../../services/social/groups/manage";
import { listMembers } from "../../services/social/groups/members";
import { silenceMember } from "../../services/social/groups/moderate";
import { assertNotBanned } from "../chat/context";
import {
	CHAT_NOT_FOUND,
	chatParam,
	DONE,
	GUILD_CHAT,
	NOT_ALLOWED,
	viewerId,
	withinAdds,
} from "./group-chat-context";

const GROUP_FULL = { code: "GROUP_FULL", status: 409 } as const;
const PLAYER_NOT_FOUND = { code: "PLAYER_NOT_FOUND", status: 404 } as const;

const memberParam = chatParam.extend({
	steamId: z.string().regex(/^\d{17}$/u, "Invalid SteamID64"),
});

const changeLimit = rateLimit({
	key: "social.group.members",
	max: 60,
	windowMs: 60_000,
});

export const groupChatMemberRoutes = new Hono<AppEnv>()
	.get(
		"/:chat/members",
		describe({
			errors: [CHAT_NOT_FOUND],
			response: groupChatMembersSchema,
			summary: "The players of a guild or group chat",
			tags: ["social"],
		}),
		requireUser,
		validate("param", chatParam),
		async (c) =>
			c.json(await listMembers(viewerId(c), c.req.valid("param").chat))
	)
	.post(
		"/:chat/members",
		describe({
			errors: [CHAT_NOT_FOUND, GUILD_CHAT, NOT_ALLOWED, GROUP_FULL],
			response: groupPlayersAddedSchema,
			summary: "Add or invite players to your group",
			tags: ["social"],
		}),
		requireUser,
		changeLimit,
		idempotent(),
		validate("param", chatParam),
		validate("json", addGroupPlayersSchema),
		async (c) => {
			assertNotBanned(c);
			const me = viewerId(c);
			const { players } = c.req.valid("json");
			const { chat } = c.req.valid("param");
			return c.json(
				await withinAdds(me, players, () => addPlayers(me, chat, players))
			);
		}
	)
	.delete(
		"/:chat/members/:steamId",
		describe({
			errors: [CHAT_NOT_FOUND, GUILD_CHAT, NOT_ALLOWED, PLAYER_NOT_FOUND],
			response: groupChatDoneSchema,
			summary: "Remove a player, or an open invite, from your group",
			tags: ["social"],
		}),
		requireUser,
		changeLimit,
		idempotent(),
		validate("param", memberParam),
		async (c) => {
			const { chat, steamId } = c.req.valid("param");
			await removePlayer(viewerId(c), chat, steamId);
			return c.json(DONE);
		}
	)
	.put(
		"/:chat/members/:steamId/silenced",
		describe({
			errors: [CHAT_NOT_FOUND, NOT_ALLOWED, PLAYER_NOT_FOUND],
			response: groupChatDoneSchema,
			summary:
				"Stop a guild member from writing in the guild chat, or let them again",
			tags: ["social"],
		}),
		requireUser,
		changeLimit,
		idempotent(),
		validate("param", memberParam),
		validate("json", silenceGroupMemberSchema),
		async (c) => {
			const { chat, steamId } = c.req.valid("param");
			const { silenced } = c.req.valid("json");
			await silenceMember(viewerId(c), chat, steamId, silenced);
			return c.json(DONE);
		}
	)
	.post(
		"/:chat/leave",
		describe({
			errors: [CHAT_NOT_FOUND, GUILD_CHAT],
			response: groupChatDoneSchema,
			summary: "Leave a group",
			tags: ["social"],
		}),
		requireUser,
		changeLimit,
		idempotent(),
		validate("param", chatParam),
		async (c) => {
			await leaveGroup(viewerId(c), c.req.valid("param").chat);
			return c.json(DONE);
		}
	)
	.put(
		"/:chat/muted",
		describe({
			errors: [CHAT_NOT_FOUND],
			response: groupChatDoneSchema,
			summary: "Turn the notifications of a guild or group chat off or on",
			tags: ["social"],
		}),
		requireUser,
		changeLimit,
		idempotent(),
		validate("param", chatParam),
		validate("json", muteGroupChatSchema),
		async (c) => {
			const { muted } = c.req.valid("json");
			await muteChat(viewerId(c), c.req.valid("param").chat, muted);
			return c.json(DONE);
		}
	)
	.post(
		"/:chat/invite/accept",
		describe({
			errors: [
				CHAT_NOT_FOUND,
				GROUP_FULL,
				{ code: "TOO_MANY_GROUPS", status: 409 },
			],
			response: groupChatDoneSchema,
			summary: "Accept an invite to a group",
			tags: ["social"],
		}),
		requireUser,
		changeLimit,
		idempotent(),
		validate("param", chatParam),
		async (c) => {
			assertNotBanned(c);
			await acceptInvite(viewerId(c), c.req.valid("param").chat);
			return c.json(DONE);
		}
	)
	.post(
		"/:chat/invite/decline",
		describe({
			errors: [CHAT_NOT_FOUND],
			response: groupChatDoneSchema,
			summary: "Decline an invite to a group",
			tags: ["social"],
		}),
		requireUser,
		changeLimit,
		idempotent(),
		validate("param", chatParam),
		async (c) => {
			await declineInvite(viewerId(c), c.req.valid("param").chat);
			return c.json(DONE);
		}
	);
