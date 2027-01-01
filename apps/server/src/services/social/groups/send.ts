// Sending to a guild or group chat (#1964). One transaction checks again that
// the writer is in, takes the next number, writes the message and tells the
// members; bells follow once it is saved.
import type { SentGroupMessage } from "@hype/contracts/group-chats";
import {
	GroupChatModel,
	GroupMessageModel,
	mongoose,
	ProfileModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { resolveEmotes } from "../../chat/emotes";
import type { StoredMention } from "../../chat/mentions";
import type { AuthorSummary } from "../authors";
import { SocialError } from "../errors";
import { mentionsAmong } from "../messages/mentions";
import {
	assertMayWrite,
	chatNotFound,
	type OpenChat,
	openChat,
	silencedError,
} from "./access";
import { ringForMessage } from "./bells";
import { type MessageRow, shownMessages } from "./shown";
import { memberIdsOf, signalMembers } from "./signals";
import { ticksFor } from "./ticks";

type ObjectId = mongoose.Types.ObjectId;

async function mentionsIn(
	chat: OpenChat,
	text: string,
	picked: readonly string[]
): Promise<StoredMention[] | undefined> {
	if (!text.includes("@")) {
		return undefined;
	}
	const people = await ProfileModel.find(
		{ userId: { $in: await memberIdsOf(chat) } },
		{ steamId: 1 }
	).lean<{ steamId: string }[]>();
	return await mentionsAmong(
		text,
		people.map((row) => row.steamId),
		picked
	);
}

/** The writer changed guild: the text was for the chat of the old one. */
const otherGuildChat = () =>
	new SocialError(
		404,
		"CHAT_NOT_FOUND",
		"You are in another guild now. Your message was not sent."
	);

/**
 * Sends `text`. `picked`: SteamIDs the writer chose from the @ list. `seenId`:
 * the chat they had open, when they say so; nothing is sent to another one.
 */
export async function sendGroupMessage(
	viewerId: ObjectId,
	ref: string,
	text: string,
	picked: readonly string[] = [],
	seenId?: string
): Promise<SentGroupMessage<AuthorSummary>> {
	const chat = await openChat(viewerId, ref);
	if (seenId && seenId !== String(chat._id)) {
		throw otherGuildChat();
	}
	if (chat.me.silencedAt) {
		throw silencedError();
	}
	const [mentions, emotes] = await Promise.all([
		mentionsIn(chat, text, picked),
		resolveEmotes([text]),
	]);
	const row = await withTransaction(async (session): Promise<MessageRow> => {
		await assertMayWrite(chat, viewerId, session);
		const at = new Date();
		const _id = new mongoose.Types.ObjectId();
		// Two messages at once both write this row, so one of them waits and
		// runs again: that keeps `seq` in order and without gaps.
		const written = await GroupChatModel.findOneAndUpdate(
			{ _id: chat._id },
			{ $inc: { seq: 1 }, $set: { lastAt: at, lastMessageId: _id } },
			{ returnDocument: "after", session }
		).lean<{ seq: number }>();
		if (!written) {
			throw chatNotFound();
		}
		const { seq } = written;
		await GroupMessageModel.create(
			[
				{
					_id,
					chatId: chat._id,
					createdAt: at,
					mentions,
					senderId: viewerId,
					seq,
					text,
				},
			],
			{ session }
		);
		await signalMembers(chat, session);
		return {
			_id,
			chatId: chat._id,
			createdAt: at,
			mentions,
			senderId: viewerId,
			seq,
			text,
		};
	});
	await ringForMessage(chat, row);
	const [shown] = await shownMessages(
		chat,
		viewerId,
		[row],
		await ticksFor(viewerId, chat)
	);
	if (!shown) {
		throw new Error("The sent message was not shown.");
	}
	return { ...shown, emotes };
}
