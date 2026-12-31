// Global chat to and from the Discord chat channel (titantf/titan#194). The
// Discord bot has no database: it asks here for the lines to post there
// (routes/discord-chat.ts), and hands in what members write in the channel.
//
// - Out: every line that goes to all servers, from the game and the website.
//   A line that came from Discord never goes back. The last place the bot sent
//   is kept, so after a restart it goes on from there (titantf/titan#3493).
// - In: one stored line per Discord message, in Global. The game servers and
//   the website read it like any other line, marked "Discord". It names nobody
//   (no mentions). Its id is made from the Discord message id, so a message
//   handed in twice is one line, and a deleted message finds its line.
// - A member who linked their account shows as their titan player, unless they
//   turned that off or the profile is private (titantf/titan#2003). Everyone
//   else shows under their Discord name with their username beside it. A ban,
//   gag or mute of the linked player holds for everyone.
import { createHash } from "node:crypto";
import {
	DISCORD_AUTHOR_PREFIX,
	showsInChat,
} from "@hype/contracts/chat-discord";
import {
	ChatMessageModel,
	DiscordChatPlaceModel,
	GLOBAL_CHAT_CHANNEL,
	mongoose,
	ProfileModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { CHAT_RELAY_CURSOR_RE, cutText } from "@hype/game-contract";

import { isDraining } from "../../lib/drain";
import { hitMongo } from "../../lib/rate-limit";
import { getActiveBan } from "../core/bans";
import { findLink } from "../discord-bot/data";
import { discordText } from "../discord-feeds/text";
import { messageLine } from "../game/players-chat/private-messages/text";
import { authorOfRow, loadAuthors } from "./authors";
import { CHAT_MESSAGE_MAX } from "./format";
import { ensureChatFeed } from "./live/feed";
import { type ChatLiveEntry, type ChatLiveRow, chatHub } from "./live/hub";
import { chatName } from "./mention-look";
import { isNetworkGagged } from "./network-gags";
import { replacedRows } from "./replace";
import {
	chatServerNames,
	DISCORD_SERVER,
	globalLineServer,
} from "./server-names";

/** An open listen call answers after this long at the latest (the bot waits 20 s). */
const LISTEN_MS = 8000;
/** Lines one listen call returns. */
const LISTEN_LIMIT = 30;
/** After a break, lines older than this are not posted to Discord any more. */
const CATCH_UP_MS = 2 * 60_000;
/** A Discord message handed in later than this is dropped. */
const LATE_MS = CATCH_UP_MS;
/** Lines one member may send, and all members together, in one window. */
const WINDOW_MS = 10_000;
const MEMBER_MAX = 5;
const CHANNEL_MAX = 20;
const NAME_MAX = 32;

/** SayText2 colours with their hex digits, which would stay behind as text. */
const COLOR_CODE_RE =
	// biome-ignore lint/suspicious/noControlCharactersInRegex: the colour bytes themselves
	/\u0008[0-9a-f]{8}|\u0007[0-9a-f]{6}/gi;
/** A command for the game's plugins or another bot, not chat. */
const COMMAND_RE = /^[!/]/;

/** One line of plain text: no colour codes or control bytes, braces as parentheses. */
export const plainLine = (text: string, max: number): string =>
	cutText(messageLine(text.replace(COLOR_CODE_RE, "")), max).trim();

const sha256 = (value: string) =>
	createHash("sha256").update(value).digest("hex");

/* ------------------------------- to Discord ------------------------------- */

export interface DiscordChatLines {
	/** Send it with the next call. */
	cursor: string;
	/** `line` is Markdown-safe text. */
	lines: { id: string; line: string }[];
}

/** Whether a stored line goes to Discord. */
const leaves = (row: ChatLiveRow): boolean =>
	row.global === true && !row.discordName;

const wanted = ({ event }: ChatLiveEntry): boolean =>
	event.kind === "message" && leaves(event.row);

const rowsOf = (entries: readonly ChatLiveEntry[]): ChatLiveRow[] =>
	entries.flatMap(({ event }) => (event.kind === "message" ? [event.row] : []));

/** Website lines of a player who is gagged or muted in game stay out. */
async function withoutGagged(rows: ChatLiveRow[]): Promise<ChatLiveRow[]> {
	const gagged = await Promise.all(
		rows.map((row) => row.web === true && isNetworkGagged(row.steamId))
	);
	return rows.filter((_, i) => !gagged[i]);
}

/** "**[HK] x1000** Kiwi: hello" for each line, with the words staff swap (#177). */
async function toDiscord(
	stored: ChatLiveRow[]
): Promise<DiscordChatLines["lines"]> {
	const rows = await replacedRows(await withoutGagged(stored));
	const [authors, names] = await Promise.all([
		loadAuthors(rows.map((row) => row.steamId)),
		chatServerNames(),
	]);
	return rows.flatMap((row) => {
		const text = discordText(plainLine(row.message ?? "", 500), 1000);
		if (!text) {
			return [];
		}
		const server = row.web ? "Web" : globalLineServer(names, row);
		const name = chatName(authorOfRow(authors, row).name) || "Unknown";
		return [
			{
				id: String(row._id),
				line: `**${discordText(server, 100)}** ${discordText(name, 100)}: ${text}`,
			},
		];
	});
}

const newestId = (rows: readonly ChatLiveRow[], id: string): string =>
	rows.reduce((max, row) => {
		const own = String(row._id);
		return own > max ? own : max;
	}, id);

/** The lines after `lastId` that are still worth posting (after a break). */
const missedRows = (lastId: string): Promise<ChatLiveRow[]> =>
	ChatMessageModel.find({
		_id: { $gt: new mongoose.Types.ObjectId(lastId) },
		createdAt: { $gt: new Date(Date.now() - CATCH_UP_MS) },
		discordName: { $exists: false },
		global: true,
	})
		.sort({ _id: 1 })
		.limit(LISTEN_LIMIT)
		.lean<ChatLiveRow[]>()
		.exec();

/** The lines after a place. `seq` null: more may be left in the database. */
async function rowsAfter(
	lastId: string,
	seq: number | null
): Promise<{ rows: ChatLiveRow[]; seq: number | null }> {
	const hub = chatHub();
	const got = seq === null ? null : hub.collect(seq, wanted, LISTEN_LIMIT);
	if (got && !got.gap) {
		return { rows: rowsOf(got.entries), seq: got.seq };
	}
	// Taken before the read: what commits during it is replayed next.
	const head = got?.seq ?? hub.head();
	const rows = await missedRows(lastId);
	return { rows, seq: rows.length === LISTEN_LIMIT ? null : head };
}

const PLACE_ID = "global";

/** The bot has posted every line up to `lastId`. Never goes back. */
const keepPlace = (lastId: string) =>
	DiscordChatPlaceModel.updateOne(
		{ _id: PLACE_ID },
		{ $max: { lastId } },
		{ upsert: true }
	);

const lastPlace = async (): Promise<string | undefined> =>
	(await DiscordChatPlaceModel.findById(PLACE_ID).lean())?.lastId;

/** The cursor of a place; without `seq` the next call reads what it missed. */
const cursorAt = (lastId: string, seq: number | null): string =>
	seq === null ? lastId : `${lastId}.${chatHub().cursor(seq)}`;

/**
 * Lines for the Discord channel after `cursor`. Sending a cursor says that all
 * lines up to it are posted; `done` says only that, for a bot that stops. A
 * call without one, from a bot that just started, answers at once with what
 * came after the last cursor sent. With nothing to say any other call stays
 * open for a while. The cursor works as for the game servers
 * (services/game/players-chat/chat.ts): after an API restart a line can come
 * twice, so the bot drops known ids.
 */
export async function listenForDiscord(input: {
	cursor?: string;
	done?: boolean;
	signal?: AbortSignal;
	wait?: number;
}): Promise<DiscordChatLines> {
	await ensureChatFeed();
	const hub = chatHub();
	const from = CHAT_RELAY_CURSOR_RE.exec(input.cursor ?? "");
	if (from) {
		await keepPlace(from[1] as string);
		if (input.done) {
			return { cursor: from[0], lines: [] };
		}
	}
	const place = from ? from[1] : await lastPlace();
	if (!place) {
		const now = mongoose.Types.ObjectId.createFromTime(
			Math.floor(Date.now() / 1000)
		);
		return { cursor: `${String(now)}.${hub.cursor()}`, lines: [] };
	}
	let lastId = place;
	let seq = from ? hub.parse(from[2]) : null;
	const deadline = Date.now() + (from ? (input.wait ?? LISTEN_MS) : 0);
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: one read after the other
		const next = await rowsAfter(lastId, seq);
		const { rows } = next;
		({ seq } = next);
		lastId = newestId(rows, lastId);
		const lines = rows.length > 0 ? await toDiscord(rows) : [];
		const left = deadline - Date.now();
		if (
			lines.length > 0 ||
			left <= 0 ||
			input.signal?.aborted ||
			isDraining()
		) {
			return { cursor: cursorAt(lastId, seq), lines };
		}
		if (seq !== null) {
			await hub.changed(left, input.signal);
		}
	}
}

/* ------------------------------ from Discord ------------------------------ */

export const DISCORD_LINE_RESULTS = [
	"posted",
	"duplicate",
	"empty",
	"late",
	"limited",
	"refused",
] as const;
export type DiscordLineResult = (typeof DISCORD_LINE_RESULTS)[number];

/** Milliseconds since Discord's epoch are above bit 22 of an id. */
const DISCORD_EPOCH_MS = 1_420_070_400_000;
const sentAt = (messageId: string): number =>
	Number(BigInt(messageId) / 4_194_304n) + DISCORD_EPOCH_MS;

/** The stored line's id: the message's time and a hash of its id. */
export const discordLineId = (messageId: string): mongoose.Types.ObjectId => {
	const seconds = Math.floor(sentAt(messageId) / 1000);
	return new mongoose.Types.ObjectId(
		seconds.toString(16).padStart(8, "0").slice(-8) +
			sha256(messageId).slice(0, 16)
	);
};

/** Who a Discord member is in chat; `player` is set only when it may show. */
async function memberOf(discordId: string): Promise<{
	/** The linked player, shown or not: bans and gags are theirs. */
	linked: string | null;
	player: { steamId: string; userId: mongoose.Types.ObjectId } | null;
}> {
	const link = await findLink(discordId);
	const profile = link
		? await ProfileModel.findOne({ userId: link.userId })
				.select({ "settings.privateProfile": 1, steamId: 1 })
				.lean<{
					settings?: { privateProfile?: boolean };
					steamId?: string;
				} | null>()
		: null;
	if (!(link && profile?.steamId)) {
		return { linked: null, player: null };
	}
	const shown = showsInChat(link) && !profile.settings?.privateProfile;
	return {
		linked: profile.steamId,
		player: shown ? { steamId: profile.steamId, userId: link.userId } : null,
	};
}

async function silenced(steamId: string): Promise<boolean> {
	const [ban, gagged] = await Promise.all([
		getActiveBan(steamId),
		isNetworkGagged(steamId),
	]);
	return ban !== null || gagged;
}

/**
 * Counts the line; true when the member or the whole channel sent too many. It
 * counts in the ten seconds it was written in: after a restart the bot hands in the
 * lines of two minutes at once, and those are no flood.
 */
async function tooMany(member: string, messageId: string): Promise<boolean> {
	const slot = Math.floor(sentAt(messageId) / WINDOW_MS);
	// Kept until every line of that time is too late to be handed in.
	const keptMs = WINDOW_MS + LATE_MS;
	const own = await hitMongo(`chat.discord.${member}.${slot}`, keptMs);
	if (own.count > MEMBER_MAX) {
		return true;
	}
	const all = await hitMongo(`chat.discord.${slot}`, keptMs);
	return all.count > CHANNEL_MAX;
}

/** The names of somebody who is not shown as a player; the same one only once. */
function discordNames(input: { name: string; username?: string }): {
	discordName: string;
	discordUsername?: string;
} {
	const username = plainLine(input.username ?? "", NAME_MAX);
	const discordName =
		plainLine(input.name, NAME_MAX) || username || "Discord member";
	return username && username.toLowerCase() !== discordName.toLowerCase()
		? { discordName, discordUsername: username }
		: { discordName };
}

/** A message of the Discord channel into Global. Never says who was refused. */
export async function postDiscordLine(input: {
	discordId: string;
	messageId: string;
	name: string;
	text: string;
	username?: string;
}): Promise<DiscordLineResult> {
	const message = plainLine(input.text, CHAT_MESSAGE_MAX);
	if (!message || COMMAND_RE.test(message)) {
		return "empty";
	}
	if (Date.now() - sentAt(input.messageId) > LATE_MS) {
		return "late";
	}
	const _id = discordLineId(input.messageId);
	// Before the limits: a bot that restarted hands in what it already had.
	if (await ChatMessageModel.exists({ _id })) {
		return "duplicate";
	}
	const hash = sha256(input.discordId).slice(0, 16);
	if (await tooMany(hash, input.messageId)) {
		return "limited";
	}
	const { linked, player } = await memberOf(input.discordId);
	if (linked && (await silenced(linked))) {
		return "refused";
	}
	const { discordName, discordUsername } = discordNames(input);
	try {
		await ChatMessageModel.create({
			_id,
			channel: GLOBAL_CHAT_CHANNEL,
			discordName,
			global: true,
			mentions: [],
			message,
			serverName: DISCORD_SERVER,
			steamId: player?.steamId ?? `${DISCORD_AUTHOR_PREFIX}${hash}`,
			// The username is kept only where it shows. It is plain text: with no
			// mentions on the line it can name or notify nobody.
			...(player ? { userId: player.userId } : { discordUsername }),
			web: false,
		});
		return "posted";
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return "duplicate";
		}
		throw error;
	}
}

/** Messages deleted in Discord leave Global too; how many lines went. */
export async function deleteDiscordLines(
	messageIds: readonly string[]
): Promise<number> {
	const { deletedCount } = await ChatMessageModel.deleteMany({
		_id: { $in: messageIds.map(discordLineId) },
		discordName: { $exists: true },
	});
	return deletedCount;
}
