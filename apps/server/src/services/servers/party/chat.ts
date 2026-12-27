// The chat of a party (titantf/titan#2202): read, write, seen. Members who
// play on a server of ours get each message there as a chat line, and answer
// it with `!pc`.
import type { PartyChat } from "@hype/contracts/party-chat";
import {
	mongoose,
	type PartyMessage,
	PartyMessageModel,
	PartyModel,
} from "@hype/db";
import {
	GAME_MESSAGE_LINE_BYTES,
	PARTY_CHAT_NOTICE,
} from "@hype/game-contract";

import { HttpError } from "../../../lib/http";
import { loadAuthors } from "../../chat/authors";
import { shownTo } from "../../chat/blocked";
import { resolveEmotes } from "../../chat/emotes";
import { normaliseChatMessage } from "../../chat/format";
import { inGameName } from "../../chat/mention-people";
import { isNetworkGagged } from "../../chat/network-gags";
import { queuePlayerPush } from "../../game/core/player-push";
import {
	cutBytes,
	messageLine,
} from "../../game/players-chat/private-messages/text";
import { writeLines } from "./chat-lines";
import { memberOf, type PartyPlayer, type PartyRow } from "./rules";
import { findPartyOf } from "./store";

type ObjectId = mongoose.Types.ObjectId;
type MessageRow = PartyMessage & { _id: ObjectId };

/** Lines shown: the newest. */
const LINES_MAX = 100;
/** More unread than this reads the same. */
const UNREAD_MAX = 99;

async function ownParty(userId: ObjectId): Promise<PartyRow> {
	const party = await findPartyOf(userId);
	if (!party) {
		throw new HttpError(409, "PARTY_NONE", "You are not in a party.");
	}
	return party;
}

/** A player reads what was said since they joined. */
const joinedOf = (party: PartyRow, userId: ObjectId) =>
	memberOf(party, userId)?.joinedAt ?? new Date();

async function chatOf(
	party: PartyRow,
	{ steamId, userId }: PartyPlayer
): Promise<PartyChat> {
	const found = await PartyMessageModel.find({
		at: { $gte: joinedOf(party, userId) },
		partyId: party._id,
	})
		.sort({ at: -1 })
		.limit(LINES_MAX)
		.lean<MessageRow[]>();
	const rows = await shownTo(found.reverse(), { userId: String(userId) });
	const [authors, emotes] = await Promise.all([
		loadAuthors(rows.map((row) => row.steamId)),
		resolveEmotes(rows.map((row) => (row.kind === "text" ? row.text : ""))),
	]);
	return {
		emotes,
		items: rows.flatMap((row) => {
			const author = authors.get(row.steamId);
			return author
				? {
						at: row.at.toISOString(),
						author,
						id: String(row._id),
						kind: row.kind,
						mine: row.steamId === steamId,
						text: row.text,
					}
				: [];
		}),
		partyId: String(party._id),
	};
}

export async function readPartyChat(player: PartyPlayer): Promise<PartyChat> {
	return await chatOf(await ownParty(player.userId), player);
}

/** The newest line and how many messages of others the player has not seen. */
export async function chatNews(
	party: PartyRow,
	userId: ObjectId
): Promise<{ last: string | null; unread: number }> {
	const member = memberOf(party, userId);
	const joined = joinedOf(party, userId);
	const read = member?.chatReadAt ?? joined;
	const [last, unread] = await Promise.all([
		PartyMessageModel.findOne({ at: { $gte: joined }, partyId: party._id })
			.sort({ at: -1 })
			.select("_id")
			.lean<{ _id: ObjectId } | null>(),
		PartyMessageModel.countDocuments(
			{
				at: { $gt: read > joined ? read : joined },
				kind: "text",
				partyId: party._id,
				userId: { $ne: userId },
			},
			{ limit: UNREAD_MAX }
		),
	]);
	return { last: last && String(last._id), unread };
}

/** Seen up to `at`, on every device; never back to an older line. */
async function markRead(
	partyId: ObjectId,
	userId: ObjectId,
	at: Date
): Promise<void> {
	await PartyModel.updateOne(
		{ _id: partyId, "members.userId": userId },
		{ $max: { "members.$.chatReadAt": at } }
	);
}

export async function readUpTo(
	{ userId }: PartyPlayer,
	last: string
): Promise<void> {
	const party = await ownParty(userId);
	const line = await PartyMessageModel.findOne({
		_id: new mongoose.Types.ObjectId(last),
		partyId: party._id,
	})
		.select("at")
		.lean<{ at: Date } | null>();
	if (line) {
		await markRead(party._id, userId, line.at);
	}
}

/** Writes one message; the other members on our servers get it there too. */
export async function writeToParty(
	player: PartyPlayer,
	typed: string,
	now = new Date()
): Promise<PartyChat> {
	const text = normaliseChatMessage(typed);
	if (!text) {
		throw new HttpError(400, "EMPTY_MESSAGE", "Message is empty.");
	}
	const party = await ownParty(player.userId);
	if (await isNetworkGagged(player.steamId, now)) {
		throw new HttpError(
			403,
			"MUTED",
			"You are muted in chat, so you cannot write to your party."
		);
	}
	await writeLines(party._id, [{ ...player, kind: "text", text }], now);
	await markRead(party._id, player.userId, now);
	const from = (await loadAuthors([player.steamId])).get(player.steamId);
	const notice = {
		data: {
			from: inGameName(from?.name ?? "") || player.steamId,
			text: cutBytes(messageLine(text), GAME_MESSAGE_LINE_BYTES),
		},
		kind: PARTY_CHAT_NOTICE,
	};
	await Promise.all(
		party.members
			.filter((member) => member.steamId !== player.steamId)
			.map(({ steamId }) =>
				queuePlayerPush({ hot: [], notice, steamId }, null, now)
			)
	);
	return await chatOf(party, player);
}
