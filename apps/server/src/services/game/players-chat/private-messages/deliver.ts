// New private messages for the players on a game server (#1967), the long
// poll `GET /private-messages`. Nothing is claimed or marked: a message that
// only showed in the game chat stays unread, and a lost answer is given again.
//
// The cursor is `<from>.<digest>`: messages since `from` were looked at, and
// `digest` names the ones the last answer had. `from` stays a little behind
// now, because a message is made just before it is stored.
import {
	ConversationModel,
	GamePresenceModel,
	mongoose,
	PrivateMessageModel,
	ProfileModel,
} from "@hype/db";
import {
	GAME_MESSAGE_LINE_BYTES,
	type GameMessagePollResponse,
} from "@hype/game-contract";

import { inGameName } from "../../../chat/mention-people";
import { networkGaggedAmong } from "../../../chat/network-gags";
import { digest, type HoldOptions, holdUntil } from "../../long-poll/hold";
import { MESSAGE_WAKE_KEY } from "../../long-poll/wake";
import { cutBytes, messageLine } from "./text";

type ObjectId = mongoose.Types.ObjectId;

/** A server that was away longer shows no older message; `!dm` has them. */
const OLDEST_MS = 10 * 60_000;
/** Longest time between making a message and seeing it stored. */
const LAG_MS = 15_000;
/** Most messages in one answer; the next one goes on from there. */
export const DELIVERY_MAX = 100;

const CURSOR_RE = /^(\d{1,15})\.([0-9a-f]{12})$/u;

interface MessageRow {
	_id: ObjectId;
	createdAt: Date;
	recipientId: ObjectId;
	senderId: ObjectId;
	seq: number;
	text: string;
}

const idAt = (ms: number): ObjectId =>
	mongoose.Types.ObjectId.createFromTime(Math.floor(ms / 1000));

const digestOf = (rows: readonly MessageRow[]): string =>
	digest(rows.map((row) => String(row._id)));

const side = (userId: ObjectId, partnerId: ObjectId) =>
	`${userId}:${partnerId}`;

/** The players on the server, by account: who may be shown what since when. */
async function receivers(serverId: ObjectId) {
	const sessions = await GamePresenceModel.find(
		{ endedAt: null, serverId },
		{ startedAt: 1, steamId: 1, userId: 1 }
	).lean<{ startedAt: Date; steamId: string; userId: ObjectId }[]>();
	return new Map(sessions.map((row) => [String(row.userId), row]));
}

/** The senders who are gagged or muted in game now, by user id. */
async function gaggedSenders(rows: MessageRow[]): Promise<Set<string>> {
	const senders = await ProfileModel.find(
		{ userId: { $in: rows.map((row) => row.senderId) } },
		{ steamId: 1, userId: 1 }
	).lean<{ steamId: string; userId: ObjectId }[]>();
	const gagged = await networkGaggedAmong(senders.map((row) => row.steamId));
	return new Set(
		senders.flatMap((row) =>
			gagged.has(row.steamId) ? [String(row.userId)] : []
		)
	);
}

/**
 * Without messages they turned off in game or already read on the website, and
 * without those of a player who is gagged in game: they wait on the website
 * (#4473).
 */
async function wanted(rows: MessageRow[]): Promise<MessageRow[]> {
	if (rows.length === 0) {
		return rows;
	}
	const to = rows.map((row) => row.recipientId);
	const [off, sides, gagged] = await Promise.all([
		ProfileModel.find(
			{ "settings.privateMessagesInGame": false, userId: { $in: to } },
			{ userId: 1 }
		).lean<{ userId: ObjectId }[]>(),
		ConversationModel.find(
			{
				partnerId: { $in: rows.map((row) => row.senderId) },
				userId: { $in: to },
			},
			{ partnerId: 1, readSeq: 1, userId: 1 }
		).lean<{ partnerId: ObjectId; readSeq: number; userId: ObjectId }[]>(),
		gaggedSenders(rows),
	]);
	const quiet = new Set(off.map((row) => String(row.userId)));
	const read = new Map(
		sides.map((row) => [side(row.userId, row.partnerId), row.readSeq])
	);
	return rows.filter(
		(row) =>
			!(
				quiet.has(String(row.recipientId)) || gagged.has(String(row.senderId))
			) && row.seq > (read.get(side(row.recipientId, row.senderId)) ?? 0)
	);
}

async function itemsOf(
	rows: readonly MessageRow[],
	players: Awaited<ReturnType<typeof receivers>>
): Promise<GameMessagePollResponse["items"]> {
	if (rows.length === 0) {
		return [];
	}
	const senders = await ProfileModel.find(
		{ userId: { $in: rows.map((row) => row.senderId) } },
		{ name: 1, steamId: 1, userId: 1 }
	).lean<{ name?: string | null; steamId: string; userId: ObjectId }[]>();
	const byUser = new Map(senders.map((row) => [String(row.userId), row]));
	return rows.flatMap((row) => {
		const sender = byUser.get(String(row.senderId));
		const player = players.get(String(row.recipientId));
		if (!(sender && player)) {
			return [];
		}
		const line = messageLine(row.text);
		const text = cutBytes(line, GAME_MESSAGE_LINE_BYTES);
		return [
			{
				at: Math.floor(row.createdAt.getTime() / 1000),
				id: String(row._id),
				more: text !== line,
				name: inGameName(sender.name ?? "") || sender.steamId,
				seq: row.seq,
				steamId: sender.steamId,
				text,
				to: player.steamId,
			},
		];
	});
}

export async function holdPrivateMessages(
	serverId: ObjectId,
	after: string | undefined,
	options: HoldOptions
): Promise<GameMessagePollResponse> {
	const now = options.now ?? Date.now;
	const [, since, seen] = CURSOR_RE.exec(after ?? "") ?? [];
	if (since === undefined) {
		return {
			cursor: `${now()}.${digestOf([])}`,
			items: [],
			wait: options.wait,
		};
	}
	const from = Math.max(Number(since), now() - OLDEST_MS);
	const read = async () => {
		const at = now();
		const players = await receivers(serverId);
		const found = await PrivateMessageModel.find(
			{
				_id: { $gte: idAt(from) },
				recipientId: {
					$in: [...players.values()].map((row) => row.userId),
				},
			},
			{ createdAt: 1, recipientId: 1, senderId: 1, seq: 1, text: 1 }
		)
			.sort({ _id: 1 })
			.limit(DELIVERY_MAX)
			.lean<MessageRow[]>();
		const rows = await wanted(
			found.filter((row) => {
				const player = players.get(String(row.recipientId));
				return player && row.createdAt >= player.startedAt;
			})
		);
		// A full answer goes on at its last message, not behind it.
		const last =
			found.length === DELIVERY_MAX
				? found.at(-1)?._id.getTimestamp().getTime()
				: undefined;
		const next = Math.max(from, Math.min(at - LAG_MS, last ?? at));
		const start = idAt(next).toHexString();
		const kept = rows.filter((row) => row._id.toHexString() >= start);
		return {
			cursor: `${next}.${digestOf(kept)}`,
			fresh: digestOf(rows) !== seen,
			players,
			rows,
		};
	};
	const answer = await holdUntil(
		[MESSAGE_WAKE_KEY],
		options,
		read,
		({ fresh }) => fresh
	);
	return {
		cursor: answer.cursor,
		items: answer.fresh ? await itemsOf(answer.rows, answer.players) : [],
		wait: options.wait,
	};
}
