// Reading private messages (#249): the inbox, one conversation, and marking
// it read. Every read starts from the signed-in player's own id, so there is
// no input that names a conversation between two other players, for staff
// neither. Staff see a message only through a report on it
// (services/support/submissions/message-record.ts).
import type { ChatMention } from "@hype/contracts/chat";
import type {
	Conversation,
	ConversationPage,
	PrivateMessage,
	PrivateMessagesRead,
} from "@hype/contracts/private-messages";
import {
	ConversationModel,
	type mongoose,
	PrivateMessageModel,
} from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import { withTransaction } from "@hype/db/lib/tx";

import { resolveEmotes } from "../../chat/emotes";
import { shownMentions } from "../../chat/mention-people";
import type { StoredMention } from "../../chat/mentions";
import { markSeenElsewhere } from "../../core/notifications-read";
import { type AuthorSummary, loadAuthors } from "../authors";
import { blockedEitherWay } from "../block-checks";
import { SocialError } from "../errors";
import { messageStop, pairOf, settingStop } from "./access";
import { MESSAGE_NOTICE, partnerBySteamId } from "./send";
import { ticksSince } from "./ticks";

type ObjectId = mongoose.Types.ObjectId;

interface MessageRow {
	_id: ObjectId;
	createdAt: Date;
	mentions?: StoredMention[] | null;
	readAt?: Date | null;
	senderId: ObjectId;
	seq: number;
	text: string;
}

const MESSAGE_FIELDS = { createdAt: 1, senderId: 1, seq: 1, text: 1 } as const;
/** `readAt` never leaves this file but through `ticked`. */
const CONVERSATION_FIELDS = {
	...MESSAGE_FIELDS,
	mentions: 1,
	readAt: 1,
} as const;

const shown = (row: MessageRow, viewerId: ObjectId): PrivateMessage => ({
	at: row.createdAt.toISOString(),
	id: String(row._id),
	mine: row.senderId.equals(viewerId),
	seq: row.seq,
	text: row.text,
});

/** When the other player read a message of the viewer's, if it may show. */
function ticked(
	row: MessageRow,
	viewerId: ObjectId,
	since: Date | null
): Pick<PrivateMessage, "readAt"> {
	const { readAt, senderId } = row;
	return since && readAt && readAt >= since && senderId.equals(viewerId)
		? { readAt: readAt.toISOString() }
		: {};
}

const mentioned = (
	mentions: ChatMention[] | undefined
): Pick<PrivateMessage, "mentions"> => (mentions ? { mentions } : {});

/**
 * One page of the player's conversations, the latest message first. After a
 * block the conversation stays, for reading back and reporting, but counts
 * nothing as unread.
 */
export async function listConversations(
	viewerId: ObjectId,
	page: { cursor?: string; limit: number }
): Promise<ConversationPage<AuthorSummary>> {
	const docs = await ConversationModel.find({
		userId: viewerId,
		...cursorFilter(page.cursor, "lastAt", -1),
	})
		.sort({ lastAt: -1, _id: -1 })
		.limit(page.limit + 1)
		.lean<
			{
				_id: ObjectId;
				lastAt: Date;
				lastMessageId: ObjectId;
				partnerId: ObjectId;
				unread: number;
			}[]
		>();
	const rows = cursorPage(docs, page.limit, (doc) => ({
		id: doc._id,
		v: doc.lastAt,
	}));
	const partners = rows.items.map((row) => row.partnerId);
	const [cards, blocked, last] = await Promise.all([
		loadAuthors(partners),
		blockedEitherWay(viewerId, partners),
		PrivateMessageModel.find(
			{ _id: { $in: rows.items.map((row) => row.lastMessageId) } },
			MESSAGE_FIELDS
		).lean<MessageRow[]>(),
	]);
	const messages = new Map(last.map((row) => [String(row._id), row]));
	return {
		emotes: await resolveEmotes(last.map((row) => row.text)),
		items: rows.items.flatMap((row) => {
			const partner = String(row.partnerId);
			const player = cards.get(partner);
			const message = messages.get(String(row.lastMessageId));
			return player && message
				? [
						{
							last: shown(message, viewerId),
							player,
							unread: blocked.has(partner) ? 0 : row.unread,
						},
					]
				: [];
		}),
		nextCursor: rows.nextCursor,
	};
}

/**
 * One page of the conversation with a player, newest message first. Without
 * a message yet it is empty, and says whether one can be sent.
 */
export async function readConversation(
	viewerId: ObjectId,
	steamId: string,
	page: { before?: number; limit: number }
): Promise<Conversation<AuthorSummary>> {
	const partner = await partnerBySteamId(viewerId, steamId);
	const [cards, mine, docs, stop, replyStop, since] = await Promise.all([
		loadAuthors([partner.userId]),
		ConversationModel.findOne(
			{ partnerId: partner.userId, userId: viewerId },
			{ unread: 1 }
		).lean<{ unread: number }>(),
		PrivateMessageModel.find(
			{
				pair: pairOf(viewerId, partner.userId),
				...(page.before ? { seq: { $lt: page.before } } : {}),
			},
			CONVERSATION_FIELDS
		)
			.sort({ seq: -1 })
			.limit(page.limit + 1)
			.lean<MessageRow[]>(),
		messageStop(viewerId, partner.userId),
		settingStop(partner.userId, viewerId),
		ticksSince(viewerId, partner.userId),
	]);
	const player = cards.get(String(partner.userId));
	if (!player) {
		throw new SocialError(
			404,
			"PLAYER_NOT_FOUND",
			"No player with that Steam ID."
		);
	}
	const items = docs.slice(0, page.limit);
	const [emotes, mentions] = await Promise.all([
		resolveEmotes(items.map((row) => row.text)),
		shownMentions(
			items.map((row) => ({
				_id: row._id,
				mentions: row.mentions,
				message: row.text,
			}))
		),
	]);
	return {
		emotes,
		items: items.map((row) => ({
			...shown(row, viewerId),
			...mentioned(mentions.get(String(row._id))),
			...ticked(row, viewerId, since),
		})),
		nextBefore: docs.length > page.limit ? (items.at(-1)?.seq ?? null) : null,
		player,
		replyStop,
		stop,
		unread: mine?.unread ?? 0,
	};
}

/**
 * Marks everything up to `seq` as seen, never back, and clears the bell. The
 * other player is told only while read ticks are on for both (./ticks.ts):
 * else nothing of theirs is written, so not even a live update hints at it.
 */
export async function markConversationRead(
	viewerId: ObjectId,
	steamId: string,
	seq: number
): Promise<PrivateMessagesRead> {
	const partner = await partnerBySteamId(viewerId, steamId);
	const mine = { partnerId: partner.userId, userId: viewerId };
	const theirs = { partnerId: viewerId, userId: partner.userId };
	const ticks = Boolean(await ticksSince(viewerId, partner.userId));
	const unread = await withTransaction(async (session) => {
		const row = await ConversationModel.findOne(
			mine,
			{ readSeq: 1, seq: 1, unread: 1 },
			{ session }
		).lean<{ readSeq: number; seq: number; unread: number }>();
		if (!row) {
			return 0;
		}
		const readSeq = Math.max(row.readSeq, Math.min(seq, row.seq));
		if (readSeq === row.readSeq) {
			return row.unread;
		}
		const now = new Date();
		const received = {
			pair: pairOf(viewerId, partner.userId),
			senderId: partner.userId,
		};
		const left = await PrivateMessageModel.countDocuments(
			{ ...received, seq: { $gt: readSeq } },
			{ session }
		);
		await ConversationModel.updateOne(
			mine,
			{ $set: { readAt: now, readSeq, unread: left } },
			{ session }
		);
		if (ticks) {
			const { modifiedCount } = await PrivateMessageModel.updateMany(
				{ ...received, seq: { $gt: row.readSeq, $lte: readSeq } },
				{ $set: { readAt: now } },
				{ session }
			);
			if (modifiedCount > 0) {
				await ConversationModel.updateOne(
					theirs,
					{ $set: { partnerReadAt: now } },
					{ session }
				);
			}
		}
		return left;
	});
	if (unread === 0) {
		await markSeenElsewhere(viewerId, {
			senderId: partner.userId,
			type: MESSAGE_NOTICE,
		});
	}
	return { unread };
}
