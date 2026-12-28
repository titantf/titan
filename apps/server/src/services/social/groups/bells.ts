// Bells of guild and group chats (#1964). They ring after the change is
// saved and may fail without undoing it. A bell also goes to phones and lock
// screens, so it never holds the text of a message.
import { type mongoose, NotificationModel, ProfileModel } from "@hype/db";

import { logEvent } from "../../../lib/request-log";
import type { StoredMention } from "../../chat/mentions";
import { markSeenElsewhere } from "../../core/notifications-read";
import { blockersAmong } from "../block-checks";
import { notify, type SocialNotification } from "../notify";
import type { OpenChat } from "./access";
import {
	chatBells,
	chatHref,
	GROUP_MENTION_NOTICE,
	GROUP_MESSAGE_NOTICE,
} from "./bell-kinds";
import { chatCard } from "./shown";
import { partiesOf } from "./ticks";

type ObjectId = mongoose.Types.ObjectId;

export const GROUP_INVITE_NOTICE = "social.group_invite";

/** A player who read the chat this lately has it open: no bell. */
const READING_MS = 60_000;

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

/**
 * Tells the members about a new message: whoever is mentioned, also in a
 * muted chat, and the others with one bell per chat until they read it.
 */
export const ringForMessage = (
	chat: OpenChat,
	senderId: ObjectId,
	mentions: readonly StoredMention[]
) =>
	bestEffort(async () => {
		const others = (await partiesOf(chat)).filter(
			(party) => !party.userId.equals(senderId)
		);
		const ids = others.map((party) => party.userId);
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
		const justNow = Date.now() - READING_MS;
		await ringOnce(
			{ "payload.href": href, senderId, type: GROUP_MENTION_NOTICE },
			heard
				.filter((party) => mentioned.has(String(party.userId)))
				.map((party) => party.userId),
			(recipientId) => ({
				message: `${sender} mentioned you in ${name}.`,
				payload: { href },
				recipientId,
				senderId,
				title: "You were mentioned",
				type: GROUP_MENTION_NOTICE,
			})
		);
		await ringOnce(
			{ "payload.href": href, type: GROUP_MESSAGE_NOTICE },
			heard
				.filter(
					(party) =>
						!(party.muted || mentioned.has(String(party.userId))) &&
						(party.readAt?.getTime() ?? 0) < justNow
				)
				.map((party) => party.userId),
			(recipientId) => ({
				message: `${sender} wrote in ${name}.`,
				payload: { href },
				recipientId,
				senderId,
				title: chat.kind === "guild" ? "Guild Chat" : "Group Chat",
				type: GROUP_MESSAGE_NOTICE,
			})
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
