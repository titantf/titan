// Bells of guild and group chats (#1964). They ring after the change is
// saved and may fail without undoing it. A bell also goes to phones and lock
// screens, so it never holds the text of a message.
import {
	GroupMessageModel,
	type mongoose,
	NotificationModel,
	ProfileModel,
} from "@hype/db";

import { logEvent } from "../../../lib/request-log";
import type { StoredMention } from "../../chat/mentions";
import { markSeenElsewhere } from "../../core/notifications-read";
import { blockersAmong } from "../block-checks";
import { lookLater, readLately } from "../late-bell";
import { notify, type SocialNotification } from "../notify";
import type { OpenChat } from "./access";
import {
	chatBells,
	chatHref,
	GROUP_MENTION_NOTICE,
	GROUP_MESSAGE_NOTICE,
} from "./bell-kinds";
import { chatCard, type MessageRow } from "./shown";
import { type Party, partiesOf } from "./ticks";

type ObjectId = mongoose.Types.ObjectId;

export const GROUP_INVITE_NOTICE = "social.group_invite";

const INVITES_HREF = "/messages";

async function bestEffort(run: () => Promise<void>): Promise<void> {
	try {
		await run();
	} catch (error) {
		logEvent("warn", { action: "social.group_bell_failed" }, error);
	}
}

async function nameOf(userId: ObjectId): Promise<string> {
	const row = await ProfileModel.findOne({ userId }, { name: 1 }).lean<{
		name?: string;
	}>();
	return row?.name || "A player";
}

/** Which of `userIds` have an unread bell of this kind, as id strings. */
async function waitingFor(
	bell: Record<string, unknown>,
	userIds: readonly ObjectId[]
): Promise<Set<string>> {
	const rows = await NotificationModel.find(
		{ ...bell, read: false, recipientId: { $in: [...userIds] } },
		{ recipientId: 1 }
	).lean<{ recipientId: ObjectId }[]>();
	return new Set(rows.map((row) => String(row.recipientId)));
}

/**
 * Rings for those without an unread bell of this kind. The new one takes the
 * place of the ones already read.
 */
async function ringOnce(
	bell: Record<string, unknown>,
	userIds: readonly ObjectId[],
	make: (recipientId: ObjectId) => SocialNotification
): Promise<void> {
	if (userIds.length === 0) {
		return;
	}
	const waiting = await waitingFor(bell, userIds);
	const ring = userIds.filter((id) => !waiting.has(String(id)));
	await NotificationModel.deleteMany({ ...bell, recipientId: { $in: ring } });
	await notify(ring.map(make));
}

const idsOf = (parties: readonly Party[]): ObjectId[] =>
	parties.map((party) => party.userId);

/** Tells `userIds` that `sender` wrote: one bell per chat until it is read. */
const ringInChat = (
	chat: OpenChat,
	senderId: ObjectId,
	sender: string,
	userIds: readonly ObjectId[]
) => {
	const href = chatHref(chat);
	return ringOnce(
		{ "payload.href": href, type: GROUP_MESSAGE_NOTICE },
		userIds,
		(recipientId) => ({
			message: `${sender} wrote in ${chatCard(chat).name}.`,
			payload: { href },
			recipientId,
			senderId,
			title: chat.kind === "guild" ? "Guild Chat" : "Group Chat",
			type: GROUP_MESSAGE_NOTICE,
		})
	);
};

/**
 * Rings for those of `userIds` whose open chat did not show the message after
 * all. Who left, muted the chat or blocked the sender meanwhile hears nothing,
 * and nobody hears of a message that was removed.
 */
async function ringIfUnread(
	chat: OpenChat,
	{ _id, senderId, seq }: MessageRow,
	userIds: readonly ObjectId[]
): Promise<void> {
	const asked = new Set(userIds.map(String));
	const [there, parties, blockers, sender] = await Promise.all([
		GroupMessageModel.exists({ _id, removedAt: null }),
		partiesOf(chat),
		blockersAmong(senderId, userIds),
		nameOf(senderId),
	]);
	if (!there) {
		return;
	}
	const unread = parties.filter(({ muted, readSeq, userId }) => {
		const id = String(userId);
		return asked.has(id) && !muted && readSeq < seq && !blockers.has(id);
	});
	await ringInChat(chat, senderId, sender, idsOf(unread));
}

/**
 * Tells the members about a new message: whoever is mentioned, also in a
 * muted chat, and the others with one bell per chat until they read it. Who
 * has the chat open gets theirs a little later, if it is still unread then.
 */
export const ringForMessage = (chat: OpenChat, message: MessageRow) =>
	bestEffort(async () => {
		const { senderId } = message;
		const mentions: readonly StoredMention[] = message.mentions ?? [];
		const others = (await partiesOf(chat)).filter(
			(party) => !party.userId.equals(senderId)
		);
		const ids = idsOf(others);
		const [blockers, named, sender] = await Promise.all([
			blockersAmong(senderId, ids),
			mentions.length > 0
				? ProfileModel.find(
						{
							steamId: { $in: mentions.map((mention) => mention.steamId) },
							userId: { $in: ids },
						},
						{ userId: 1 }
					).lean<{ userId: ObjectId }[]>()
				: [],
			nameOf(senderId),
		]);
		const mentioned = new Set(named.map((row) => String(row.userId)));
		const heard = others.filter((party) => !blockers.has(String(party.userId)));
		const href = chatHref(chat);
		const { name } = chatCard(chat);
		await ringOnce(
			{ "payload.href": href, senderId, type: GROUP_MENTION_NOTICE },
			idsOf(heard.filter((party) => mentioned.has(String(party.userId)))),
			(recipientId) => ({
				message: `${sender} mentioned you in ${name}.`,
				payload: { href },
				recipientId,
				senderId,
				title: "You were mentioned",
				type: GROUP_MENTION_NOTICE,
			})
		);
		const rest = heard.filter(
			(party) => !(party.muted || mentioned.has(String(party.userId)))
		);
		const now = Date.now();
		const reading = idsOf(
			rest.filter((party) => readLately(party.readAt, now))
		);
		// Before the bells below: they may fail, and this one stands alone.
		if (reading.length > 0) {
			lookLater(() => ringIfUnread(chat, message, reading));
		}
		await ringInChat(
			chat,
			senderId,
			sender,
			idsOf(rest.filter((party) => !readLately(party.readAt, now)))
		);
	});

/** Tells players that they were asked into a group. */
export const ringForInvites = (
	chat: { _id: ObjectId; name: string },
	byId: ObjectId,
	userIds: readonly ObjectId[]
) =>
	bestEffort(async () => {
		if (userIds.length === 0) {
			return;
		}
		const by = await nameOf(byId);
		const chatId = String(chat._id);
		await ringOnce(
			{ "payload.chatId": chatId, type: GROUP_INVITE_NOTICE },
			userIds,
			(recipientId) => ({
				message: `${by} invited you to the group ${chat.name}.`,
				payload: { chatId, href: INVITES_HREF },
				recipientId,
				senderId: byId,
				title: "Group Invite",
				type: GROUP_INVITE_NOTICE,
			})
		);
	});

const markSeen = (recipientId: ObjectId, filter: Record<string, unknown>) =>
	bestEffort(() => markSeenElsewhere(recipientId, filter));

/** The player read the chat to its end, or is no longer in it. */
export const clearChatBells = (
	chat: Pick<OpenChat, "_id" | "kind">,
	recipientId: ObjectId
) => markSeen(recipientId, chatBells(chat));

/** The invite was answered. */
export const clearInviteBell = (chatId: ObjectId, recipientId: ObjectId) =>
	markSeen(recipientId, {
		"payload.chatId": String(chatId),
		type: GROUP_INVITE_NOTICE,
	});
