/**
 * Guild chats and private group chats (#1964): request and response shapes
 * of `/api/social/group-chats`. Both are one thing here, a chat of several
 * players. The viewer's guild chat has the address `guild`, never an id, so
 * nobody can ask for another guild's; a group has an id, which answers 404 to
 * everyone who is not in it, staff too.
 */
import { z } from "zod";

import type { ChatMention } from "./chat";
import {
	GROUP_CHAT_MAX_MEMBERS,
	GROUP_CHAT_NAME_MAX,
	GROUP_CHAT_NAME_MIN,
} from "./group-chats-limits";
import {
	privateMessageSchema,
	sendPrivateMessageSchema,
} from "./private-messages";

export * from "./group-chats-limits";

const playerSchema = z.looseObject({
	name: z.string(),
	steamId: z.string(),
});
const emotesSchema = z.record(z.string(), z.string());
const steamIdSchema = z.string().regex(/^\d{17}$/u, "Invalid SteamID64");

/** `guild`, or the id of a group. */
export const groupChatRefSchema = z
	.string()
	.regex(/^(?:guild|[a-f0-9]{24})$/u, "Invalid chat");

/** What the viewer is in a chat; a guild's are its own ranks. */
export const groupChatRankSchema = z.enum(["owner", "officer", "member"]);
export type GroupChatRank = z.infer<typeof groupChatRankSchema>;

export const groupMessageSchema = privateMessageSchema
	.omit({ readAt: true })
	.extend({
		/** The viewer may remove it for everyone. */
		canRemove: z.boolean(),
		/**
		 * Every member whose read ticks count has read it (GET .../reads says
		 * who). Only on the viewer's own messages, absent when the viewer has
		 * read ticks off or nobody's count.
		 */
		readByAll: z.boolean().optional(),
		/** A leader took it down: `text` is empty. */
		removed: z.boolean(),
		/** Null when the account is gone. */
		sender: playerSchema.nullable(),
	});
export interface GroupMessage<Player>
	extends Omit<z.infer<typeof groupMessageSchema>, "mentions" | "sender"> {
	mentions?: ChatMention[];
	sender: Player | null;
}

export const sentGroupMessageSchema = groupMessageSchema.extend({
	emotes: emotesSchema,
});
export interface SentGroupMessage<Player> extends GroupMessage<Player> {
	emotes: Record<string, string>;
}

/** What every place that names a chat needs: the sidebar, the page header. */
export const groupChatCardSchema = z.object({
	/** The guild's look and page, for the guild chat. */
	guild: z
		.object({ color: z.string(), emblem: z.string(), tag: z.string() })
		.nullable(),
	/** The id of the chat; live hints name it. */
	id: z.string(),
	kind: z.enum(["guild", "group"]),
	memberCount: z.number().int().nonnegative(),
	/** The viewer turned its notifications off. */
	muted: z.boolean(),
	name: z.string(),
	/** A group's own picture. */
	picture: z.string().nullable(),
	/** `guild`, or the id: the last part of its address on the site and here. */
	ref: groupChatRefSchema,
});
export type GroupChatCard = z.infer<typeof groupChatCardSchema>;

export const groupChatRowSchema = groupChatCardSchema.extend({
	/** Newest message the viewer may see; null in a chat without one. */
	last: groupMessageSchema.nullable(),
	/** Counts to GROUP_CHAT_UNREAD_MAX. */
	unread: z.number().int().nonnegative(),
});
export interface GroupChatRow<Player> extends GroupChatCard {
	last: GroupMessage<Player> | null;
	unread: number;
}

/** A group a player was asked into; it shows nothing of what is written. */
export const groupChatInviteSchema = z.object({
	at: z.string(),
	by: playerSchema.nullable(),
	id: z.string(),
	memberCount: z.number().int().nonnegative(),
	name: z.string(),
	picture: z.string().nullable(),
});
export interface GroupChatInvite<Player>
	extends Omit<z.infer<typeof groupChatInviteSchema>, "by"> {
	by: Player | null;
}

/** GET /: all of the viewer's chats, latest message first. No pages. */
export const groupChatListSchema = z.object({
	emotes: emotesSchema,
	groups: z.array(groupChatRowSchema),
	guild: groupChatRowSchema.nullable(),
	invites: z.array(groupChatInviteSchema),
});
export interface GroupChatList<Player> {
	emotes: Record<string, string>;
	groups: GroupChatRow<Player>[];
	guild: GroupChatRow<Player> | null;
	invites: GroupChatInvite<Player>[];
}

/** GET /:chat: one page of messages, newest first, as in private messages. */
export const groupChatSchema = z.object({
	chat: groupChatCardSchema,
	emotes: emotesSchema,
	items: z.array(groupMessageSchema),
	nextBefore: z.number().int().positive().nullable(),
	rank: groupChatRankSchema,
	/** A leader muted the viewer: they read, but cannot write. */
	silenced: z.boolean(),
	unread: z.number().int().nonnegative(),
});
export interface GroupChat<Player>
	extends Omit<z.infer<typeof groupChatSchema>, "items"> {
	items: GroupMessage<Player>[];
}

export const groupChatMemberSchema = z.object({
	/** The viewer may remove this player from the group. */
	canRemove: z.boolean(),
	/** The viewer may stop this player from writing. Guild chat only. */
	canSilence: z.boolean(),
	joinedAt: z.string(),
	player: playerSchema,
	rank: groupChatRankSchema,
	silenced: z.boolean(),
});
/** GET /:chat/members. `invited`: a group's open invites, for its owner. */
export const groupChatMembersSchema = z.object({
	invited: z.array(playerSchema),
	items: z.array(groupChatMemberSchema),
});
export interface GroupChatMembers<Player> {
	invited: Player[];
	items: (Omit<z.infer<typeof groupChatMemberSchema>, "player"> & {
		player: Player;
	})[];
}

/** GET /:chat/messages/:id/reads: who read a message of the viewer's. */
export const groupMessageReadsSchema = z.object({
	items: z.array(
		z.object({
			/** Null when it was read too long ago to say. */
			at: z.string().nullable(),
			player: playerSchema,
		})
	),
});
export interface GroupMessageReads<Player> {
	items: { at: string | null; player: Player }[];
}

/** GET /:chat/typing: players writing now, without the viewer. */
export const groupTypingSchema = z.object({ items: z.array(playerSchema) });
export interface GroupTyping<Player> {
	items: Player[];
}

const nameSchema = z
	.string()
	.trim()
	.min(GROUP_CHAT_NAME_MIN)
	.max(GROUP_CHAT_NAME_MAX);
const playersSchema = z
	.array(steamIdSchema)
	.min(1)
	.max(GROUP_CHAT_MAX_MEMBERS - 1);
/** Id of a picture the same player uploaded (`/api/media/uploads`). */
const pictureIdSchema = z.string().regex(/^[a-f0-9]{32}$/u, "Invalid picture");

export const createGroupChatSchema = z.object({
	name: nameSchema,
	pictureId: pictureIdSchema.optional(),
	players: playersSchema,
});
export type CreateGroupChatInput = z.infer<typeof createGroupChatSchema>;

/** `pictureId: null` takes the picture off. */
export const editGroupChatSchema = z
	.object({
		name: nameSchema.optional(),
		pictureId: pictureIdSchema.nullable().optional(),
	})
	.refine((edit) => edit.name !== undefined || edit.pictureId !== undefined, {
		message: "Nothing to change",
	});
export type EditGroupChatInput = z.infer<typeof editGroupChatSchema>;

export const addGroupPlayersSchema = z.object({ players: playersSchema });

/**
 * What became of each player: in at once, asked (their setting does not let
 * the owner write to them, or they left before), or left out (a block, a
 * declined invite, no such player). The answer does not say why.
 */
export const groupPlayersAddedSchema = z.object({
	added: z.array(steamIdSchema),
	id: z.string(),
	invited: z.array(steamIdSchema),
	skipped: z.array(steamIdSchema),
});
export type GroupPlayersAdded = z.infer<typeof groupPlayersAddedSchema>;

/** POST /:chat/messages takes what a private message takes. */
export const sendGroupMessageSchema = sendPrivateMessageSchema;
/**
 * POST /:chat/messages?chatId=: the id of the chat the writer has open. The
 * address `guild` is another chat after they changed guild, and what was
 * written for the old one is then refused (404 CHAT_NOT_FOUND).
 */
export const sendGroupMessageQuerySchema = z.object({
	chatId: z
		.string()
		.regex(/^[a-f0-9]{24}$/u, "Invalid chat")
		.optional(),
});

export const muteGroupChatSchema = z.object({ muted: z.boolean() });
export const silenceGroupMemberSchema = z.object({ silenced: z.boolean() });

/** The answer of the writes that change nothing a page has to be told. */
export const groupChatDoneSchema = z.object({ ok: z.literal(true) });
