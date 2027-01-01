// Sending a private message (#249). One transaction writes the message, both
// sides of the conversation and the bell, so a conversation never shows a
// message its inbox does not know about. Only the bell of a player who has the
// conversation open comes later, if at all (late-bell.ts). Sent twice under
// one Idempotency-Key it is one message (lib/idempotency.ts).
import type { SentPrivateMessage } from "@hype/contracts/private-messages";
import {
	ConversationModel,
	mongoose,
	NotificationModel,
	PrivateMessageModel,
	ProfileModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { resolveEmotes } from "../../chat/emotes";
import { shownMentions } from "../../chat/mention-people";
import { blockersAmong } from "../block-checks";
import { SocialError } from "../errors";
import { userBySteamId } from "../follows";
import { lookLater, readLately } from "../late-bell";
import { notify } from "../notify";
import { messageStop, pairOf, stopError } from "./access";
import { messageMentions } from "./mentions";

type ObjectId = mongoose.Types.ObjectId;

export const MESSAGE_NOTICE = "social.message";

/** The other player of a conversation. Throws on an unknown one and yourself. */
export async function partnerBySteamId(
	viewerId: ObjectId,
	steamId: string
): Promise<{ steamId: string; userId: ObjectId }> {
	const partner = await userBySteamId(steamId);
	if (partner.userId.equals(viewerId)) {
		throw new SocialError(
			400,
			"CANNOT_MESSAGE_SELF",
			"You cannot send yourself a private message."
		);
	}
	return partner;
}

/** Whether these two have written to each other before. */
export const hasConversation = async (
	userId: ObjectId,
	partnerId: ObjectId
): Promise<boolean> =>
	Boolean(await ConversationModel.exists({ partnerId, userId }));

/**
 * One bell per conversation: while an unread one waits, more messages add
 * nothing, and a new one takes the place of the ones already read.
 */
async function ring(
	senderId: ObjectId,
	recipientId: ObjectId,
	session: mongoose.ClientSession
): Promise<void> {
	const mine = { recipientId, senderId, type: MESSAGE_NOTICE };
	const waiting = await NotificationModel.exists({
		...mine,
		read: false,
	}).session(session);
	if (waiting) {
		return;
	}
	const sender = await ProfileModel.findOne(
		{ userId: senderId },
		{ name: 1, steamId: 1 },
		{ session }
	).lean<{ name?: string; steamId: string }>();
	if (!sender) {
		return;
	}
	await NotificationModel.deleteMany(mine, { session });
	await notify(
		[
			{
				// The text stays in the conversation: a bell also goes to phones
				// and lock screens.
				message: `${sender.name || "A player"} sent you a private message.`,
				payload: {
					href: `/messages/${sender.steamId}`,
					steamId: sender.steamId,
				},
				recipientId,
				senderId,
				title: "Private Message",
				type: MESSAGE_NOTICE,
			},
		],
		session
	);
}

/** Rings when the open conversation did not show message `seq` after all. */
async function ringIfUnread(
	senderId: ObjectId,
	recipientId: ObjectId,
	seq: number
): Promise<void> {
	const blockers = await blockersAmong(senderId, [recipientId]);
	if (blockers.size > 0) {
		return;
	}
	await withTransaction(async (session) => {
		const unread = await ConversationModel.exists({
			partnerId: senderId,
			readSeq: { $lt: seq },
			userId: recipientId,
		}).session(session);
		if (unread) {
			await ring(senderId, recipientId, session);
		}
	});
}

/**
 * Sends `text` from one player to another. Throws when they may not write.
 * `picked`: SteamIDs the writer chose from the @ list.
 */
export async function sendPrivateMessage(
	senderId: ObjectId,
	recipientId: ObjectId,
	text: string,
	picked: readonly string[] = []
): Promise<SentPrivateMessage> {
	const stop = await messageStop(senderId, recipientId);
	if (stop) {
		throw stopError(stop);
	}
	const [mentions, emotes] = await Promise.all([
		messageMentions(text, recipientId, picked),
		resolveEmotes([text]),
	]);
	const { reading, sent } = await withTransaction(async (session) => {
		const at = new Date();
		const _id = new mongoose.Types.ObjectId();
		const last = { lastAt: at, lastMessageId: _id };
		// Two messages at once both write this row, so one of them waits and
		// runs again: that is what keeps `seq` in order and without gaps.
		const theirs = await ConversationModel.findOneAndUpdate(
			{ partnerId: senderId, userId: recipientId },
			{
				$inc: { seq: 1, unread: 1 },
				$set: last,
				$setOnInsert: { createdAt: at, readSeq: 0 },
			},
			{ returnDocument: "after", session, upsert: true }
		).lean<{ readAt?: Date | null; seq: number }>();
		if (!theirs) {
			throw new Error("The conversation was not written.");
		}
		await ConversationModel.updateOne(
			{ partnerId: recipientId, userId: senderId },
			{
				$set: { ...last, seq: theirs.seq },
				$setOnInsert: { createdAt: at, readSeq: 0, unread: 0 },
			},
			{ session, upsert: true }
		);
		await PrivateMessageModel.create(
			[
				{
					_id,
					createdAt: at,
					mentions,
					pair: pairOf(senderId, recipientId),
					recipientId,
					senderId,
					seq: theirs.seq,
					text,
				},
			],
			{ session }
		);
		const hasItOpen = readLately(theirs.readAt, at.getTime());
		if (!hasItOpen) {
			await ring(senderId, recipientId, session);
		}
		return {
			reading: hasItOpen,
			sent: {
				at: at.toISOString(),
				id: String(_id),
				mine: true,
				seq: theirs.seq,
				text,
			},
		};
	});
	if (reading) {
		lookLater(() => ringIfUnread(senderId, recipientId, sent.seq));
	}
	const named = await shownMentions([
		{ _id: sent.id, mentions, message: text },
	]);
	const shown = named.get(sent.id);
	return { ...sent, emotes, ...(shown ? { mentions: shown } : {}) };
}
