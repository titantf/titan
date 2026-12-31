// Reading guild and group chats (#1964): the list and one chat's messages.
import type {
	GroupChat,
	GroupChatInvite,
	GroupChatList,
	GroupChatRow,
} from "@hype/contracts/group-chats";
import {
	GroupChatModel,
	GroupInviteModel,
	GroupMessageModel,
	type mongoose,
} from "@hype/db";

import { resolveEmotes } from "../../chat/emotes";
import { type AuthorSummary, loadAuthors } from "../authors";
import { blockedEitherWay, blockedIdsOf } from "../block-checks";
import {
	type ChatRow,
	type OpenChat,
	openChat,
	openGroups,
	openGuildChat,
} from "./access";
import { clearChatBells } from "./bells";
import {
	chatCard,
	MESSAGE_FIELDS,
	type MessageRow,
	shownMessages,
	unreadIn,
	visibleTo,
} from "./shown";
import { ticksFor } from "./ticks";

type ObjectId = mongoose.Types.ObjectId;

async function lastMessage(
	chat: OpenChat,
	blocked: readonly ObjectId[]
): Promise<MessageRow | null> {
	if (chat.seq <= chat.me.sinceSeq) {
		return null;
	}
	return await GroupMessageModel.findOne(
		visibleTo(chat, blocked),
		MESSAGE_FIELDS
	)
		.sort({ seq: -1 })
		.lean<MessageRow>();
}

interface ListedChat {
	at: number;
	row: GroupChatRow<AuthorSummary>;
}

async function listed(
	chat: OpenChat,
	viewerId: ObjectId,
	blocked: readonly ObjectId[]
): Promise<ListedChat> {
	const [message, unread] = await Promise.all([
		lastMessage(chat, blocked),
		unreadIn(chat, viewerId, blocked),
	]);
	const [last] = message ? await shownMessages(chat, viewerId, [message]) : [];
	return {
		// A group without a message yet stands where the player joined it.
		at: (message?.createdAt ?? chat.me.joinedAt).getTime(),
		row: { ...chatCard(chat), last: last ?? null, unread },
	};
}

/**
 * Open invites of a player. One to a group whose owner blocked them since, or
 * whom they blocked, does not exist for them (accepting answers the same).
 */
async function invitesOf(
	viewerId: ObjectId
): Promise<GroupChatInvite<AuthorSummary>[]> {
	const rows = await GroupInviteModel.find(
		{ state: "open", userId: viewerId },
		{ at: 1, byId: 1, chatId: 1 }
	)
		.sort({ at: -1 })
		.lean<{ at: Date; byId: ObjectId; chatId: ObjectId }[]>();
	if (rows.length === 0) {
		return [];
	}
	const chats = await GroupChatModel.find({
		_id: { $in: rows.map((row) => row.chatId) },
		kind: "group",
	}).lean<ChatRow[]>();
	const byId = new Map(chats.map((chat) => [String(chat._id), chat]));
	const [people, blocked] = await Promise.all([
		loadAuthors(rows.map((row) => row.byId)),
		blockedEitherWay(
			viewerId,
			chats.flatMap((chat) => (chat.ownerId ? [chat.ownerId] : []))
		),
	]);
	return rows.flatMap((row) => {
		const chat = byId.get(String(row.chatId));
		return chat && !blocked.has(String(chat.ownerId))
			? [
					{
						at: row.at.toISOString(),
						by: people.get(String(row.byId)) ?? null,
						id: String(row.chatId),
						memberCount: chat.memberCount,
						name: chat.name ?? "",
						picture: chat.pictureUrl ?? null,
					},
				]
			: [];
	});
}

/** The guild chat, the groups (latest message first) and open invites. */
export async function listChats(
	viewerId: ObjectId
): Promise<GroupChatList<AuthorSummary>> {
	const [guildChat, groups, blocked, invites] = await Promise.all([
		openGuildChat(viewerId),
		openGroups(viewerId),
		blockedIdsOf(viewerId),
		invitesOf(viewerId),
	]);
	const [guild, rows] = await Promise.all([
		guildChat && listed(guildChat, viewerId, blocked),
		Promise.all(groups.map((chat) => listed(chat, viewerId, blocked))),
	]);
	rows.sort((a, b) => b.at - a.at);
	const all = guild ? [guild, ...rows] : rows;
	return {
		emotes: await resolveEmotes(all.map(({ row }) => row.last?.text ?? "")),
		groups: rows.map(({ row }) => row),
		guild: guild?.row ?? null,
		invites,
	};
}

/** One page of a chat's messages, newest first. */
export async function readChat(
	viewerId: ObjectId,
	ref: string,
	page: { before?: number; limit: number }
): Promise<GroupChat<AuthorSummary>> {
	const chat = await openChat(viewerId, ref);
	const [blocked, ticks] = await Promise.all([
		blockedIdsOf(viewerId),
		ticksFor(viewerId, chat),
	]);
	const [docs, unread] = await Promise.all([
		GroupMessageModel.find(
			visibleTo(chat, blocked, page.before ? { below: page.before } : {}),
			MESSAGE_FIELDS
		)
			.sort({ seq: -1 })
			.limit(page.limit + 1)
			.lean<MessageRow[]>(),
		unreadIn(chat, viewerId, blocked),
	]);
	if (unread === 0) {
		// The message a bell was about may be removed, or its writer blocked
		// since. The page then has nothing to mark read, and a bell that waits
		// would keep the next message from ringing.
		await clearChatBells(chat, viewerId);
	}
	const rows = docs.slice(0, page.limit);
	const items = await shownMessages(chat, viewerId, rows, ticks);
	return {
		chat: chatCard(chat),
		emotes: await resolveEmotes(items.map((item) => item.text)),
		items,
		nextBefore: docs.length > page.limit ? (rows.at(-1)?.seq ?? null) : null,
		rank: chat.rank,
		silenced: Boolean(chat.me.silencedAt),
		unread,
	};
}
