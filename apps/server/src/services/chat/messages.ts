// Cross-server chat: channels, history, polling and posting. New lines reach
// viewers through the live stream (live/web.ts); the polling read stays as
// the fallback for clients that cannot hold a stream open.
import type {
	ChannelList,
	ChatChannel,
	ChatMessage,
	MessagesResponse,
	OpenChannelResponse,
	PostMessageResponse,
} from "@hype/contracts/chat";
import { ChatMessageModel, GLOBAL_CHAT_CHANNEL } from "@hype/db";

import { authorOfRow, loadAuthors } from "./authors";
import { idOf, shownTo } from "./blocked";
import { ObjectId } from "./db";
import type { ChatActor } from "./emotes";
import { resolveEmotes } from "./emotes";
import { ChatError } from "./errors";
import {
	CHANNEL_INITIAL_LIMIT,
	CHANNEL_PAGE_LIMIT,
	cleanServerName,
	isValidChannel,
} from "./format";
import { ensureChatFeed } from "./live/feed";
import { type ChatLiveRow, chatHub } from "./live/hub";
import { channelMembers, sharedChannelMembers } from "./members";
import {
	mentionsOf,
	sendMentionNotices,
	shownMentions,
} from "./mention-people";
import { lastMessages } from "./previews";
import { readsOf } from "./reads";
import { replacedRows } from "./replace";
import { chatServerNames, globalLineServer } from "./server-names";
import {
	type ChatServer,
	chatServerDirectory,
	hasChatServerDirectory,
} from "./servers";
import { eventsCursor, type TimelineLines, timelineIn } from "./timeline";
import { viewersFor } from "./web-viewers";

/* ---------------------------------- types --------------------------------- */

export type ChatMessageDto = ChatMessage<Date>;
export type ChatChannelDto = ChatChannel<Date>;

/** A stored chat line (one shape for reads and for the live hub). */
export type MessageRow = ChatLiveRow;

/* -------------------------------- channels -------------------------------- */

export const isGlobal = (channel: string) => channel === GLOBAL_CHAT_CHANNEL;

/**
 * Mongo filter for a channel: global shows every message (legacy load_chat).
 * The phrases of chat bubbles (titantf/titan#1776) and team chat
 * (titantf/titan#2805) are in no channel.
 */
const channelFilter = (channel: string) => ({
	bubble: { $ne: true },
	teamOnly: { $ne: true },
	...(isGlobal(channel) ? {} : { channel }),
});

function assertChannel(channel: string): void {
	if (!isValidChannel(channel)) {
		throw new ChatError(400, "INVALID_CHANNEL", "Invalid chat channel.");
	}
}

const serverToChannel = (s: ChatServer): ChatChannelDto => ({
	connecting: s.connecting,
	countryId: s.countryId,
	flagId: s.flagId,
	id: s.ip,
	joinable: s.online,
	kind: "server",
	map: s.online ? s.map : "",
	name: s.online ? cleanServerName(s.hostname) : "",
	online: s.online,
	last: null,
	players: s.online ? s.players : 0,
	slots: s.online ? s.slots : 0,
});

const contains = (haystack: string, needle: string) =>
	haystack.toLowerCase().includes(needle);

/**
 * Channels for the sidebar (legacy load_chatlist.php), each open channel with
 * a preview of its newest message ("You: …" for the viewer's own).
 */
export async function listChannels(
	search = "",
	viewer: Pick<ChatActor, "steamId" | "userId"> | null = null
): Promise<ChannelList<Date>> {
	// Taken before the read: the stream replays whatever commits after it.
	await ensureChatFeed();
	const live = chatHub().cursor();
	const q = search.trim().toLowerCase();
	const servers = await chatServerDirectory().listServers();
	// Legacy order: region_id DESC, country_id ASC.
	servers.sort(
		(a, b) =>
			b.regionId.localeCompare(a.regionId) ||
			a.countryId.localeCompare(b.countryId)
	);
	let players = 0;
	let slots = 0;
	const channels: ChatChannelDto[] = [];
	for (const server of servers) {
		if (!server.online) {
			// Legacy always lists dead servers (greyed out), regardless of the search.
			channels.push(serverToChannel(server));
			continue;
		}
		players += server.players;
		slots += server.slots;
		if (
			!q ||
			contains(server.countryId, q) ||
			contains(server.hostname, q) ||
			contains(server.map, q)
		) {
			channels.push(serverToChannel(server));
		}
	}
	if (!hasChatServerDirectory()) {
		// No servers package wired yet: offer channels that have recent history.
		const recent = await ChatMessageModel.aggregate<{
			_id: string;
			serverName: string;
		}>([
			{ $match: { channel: { $ne: GLOBAL_CHAT_CHANNEL } } },
			{ $sort: { _id: -1 } },
			{ $limit: 5000 },
			{ $group: { _id: "$channel", serverName: { $first: "$serverName" } } },
			{ $sort: { _id: 1 } },
		]);
		for (const row of recent) {
			const name = cleanServerName(row.serverName || row._id);
			if (q && !contains(name, q)) {
				continue;
			}
			channels.push({
				connecting: 0,
				countryId: "",
				flagId: "",
				id: row._id,
				joinable: true,
				kind: "server",
				last: null,
				map: "",
				name,
				online: false,
				players: 0,
				slots: 0,
			});
		}
	}
	const showGlobal = !q || "global".includes(q);
	const globalChannel: ChatChannelDto = {
		connecting: 0,
		countryId: "",
		flagId: "",
		id: GLOBAL_CHAT_CHANNEL,
		joinable: true,
		kind: "global",
		last: null,
		map: "",
		name: "Global",
		online: true,
		players,
		slots,
	};
	const listed = showGlobal ? [globalChannel, ...channels] : channels;
	const [previews, reads] = await Promise.all([
		lastMessages(
			listed.filter((c) => c.joinable).map((c) => c.id),
			viewer
		),
		readsOf(viewer?.userId),
	]);
	return {
		channels: listed.map((c) => ({
			...c,
			last: previews.last.get(c.id) ?? null,
		})),
		emotes: previews.emotes,
		global: { players, slots },
		live,
		reads,
	};
}

/** Server display name + map for a channel (legacy chat_post.php). */
async function channelServerInfo(
	channel: string
): Promise<{ map: string; name: string; server: ChatServer | null }> {
	if (isGlobal(channel)) {
		return { map: "", name: "Global", server: null };
	}
	const servers = await chatServerDirectory().listServers();
	const server = servers.find((s) => s.ip === channel) ?? null;
	if (server?.online) {
		return { map: server.map, name: cleanServerName(server.hostname), server };
	}
	return { map: "Unknown", name: "Unknown", server };
}

/* -------------------------------- messages -------------------------------- */

/**
 * Rows as the client shows them in `channel`, with the words staff swap
 * (#177). Apart from `mine` the result only depends on whether `channel` is
 * the global one.
 */
export async function toDtos(
	stored: MessageRow[],
	channel: string,
	viewer: Pick<ChatActor, "steamId"> | null
): Promise<{
	emotes: Record<string, string>;
	items: ChatMessageDto[];
}> {
	const rows = await replacedRows(stored);
	const [authors, emotes, names, mentions] = await Promise.all([
		loadAuthors(rows.map((r) => r.steamId)),
		resolveEmotes(rows.map((r) => r.message ?? "")),
		// Global names each line's server (#1353); a server channel is one server.
		isGlobal(channel) ? chatServerNames() : null,
		shownMentions(rows),
	]);
	const items = rows.map((r) => ({
		author: authorOfRow(authors, r),
		channel: r.channel,
		createdAt: r.createdAt,
		id: String(r._id),
		map: r.map ?? "",
		...(mentions.has(String(r._id))
			? { mentions: mentions.get(String(r._id)) }
			: {}),
		message: r.message ?? "",
		mine: viewer?.steamId === r.steamId,
		serverName: names ? globalLineServer(names, r) : (r.serverName ?? ""),
		web: !!r.web,
	}));
	return { emotes, items };
}

/**
 * Open a channel (legacy load_chat.php): the last 100 messages (oldest first),
 * who is currently in the channel and the polling cursors.
 */
export async function openChannel(
	channel: string,
	viewer: ChatActor | null
): Promise<OpenChannelResponse<Date>> {
	assertChannel(channel);
	// Taken before the read: the stream replays whatever commits after it.
	await ensureChatFeed();
	const live = chatHub().cursor();
	const [rows, info, players, viewers, reads] = await Promise.all([
		// limit + 1: `hasMore` without an extra empty round trip.
		ChatMessageModel.find(channelFilter(channel))
			.sort({ _id: -1 })
			.limit(CHANNEL_INITIAL_LIMIT + 1)
			.lean<MessageRow[]>(),
		channelServerInfo(channel),
		channelMembers(channel),
		viewersFor(channel, viewer),
		readsOf(viewer?.userId, channel),
	]);
	const hasMore = rows.length > CHANNEL_INITIAL_LIMIT;
	rows.length = Math.min(rows.length, CHANNEL_INITIAL_LIMIT);
	rows.reverse();
	const [{ emotes, items }, lines] = await Promise.all([
		shownTo(rows, viewer).then((shown) => toDtos(shown, channel, viewer)),
		// From the oldest message shown (or the start of history) up to now.
		timelineIn(
			channel,
			{ since: hasMore ? rows[0]?.createdAt : undefined },
			viewer
		),
	]);
	return {
		channel: {
			id: channel,
			map: info.map,
			name: isGlobal(channel) ? "Global" : info.name,
		},
		cursor: {
			after: idOf(rows.at(-1)),
			before: idOf(rows[0]),
			eventsAfter: new Date(),
			live,
		},
		emotes,
		events: lines.events,
		hasMore,
		items,
		maps: lines.maps,
		players,
		reads,
		...(viewers ? { viewers } : {}),
	};
}

/** When the message a history page starts below was written. */
async function messageTime(id: string): Promise<Date> {
	const row = await ChatMessageModel.findById(id, { createdAt: 1 }).lean<{
		createdAt: Date;
	} | null>();
	// A removed line: its id still holds the second it was written in.
	return (
		row?.createdAt ?? new Date(new ObjectId(id).getTimestamp().getTime() + 999)
	);
}

export interface MessagesQuery {
	/** Return messages newer than this id (polling, oldest first). */
	after?: string;
	/** Return messages older than this id (history, oldest first). */
	before?: string;
	/** A poll: also return the system lines after this time. */
	eventsAfter?: Date;
	limit?: number;
}

/**
 * Poll for new messages (`after`) or page back through history (`before`)
 * (legacy load_chat_history.php direction new/old).
 */
export async function listMessages(
	channel: string,
	query: MessagesQuery,
	viewer: ChatActor | null
): Promise<MessagesResponse<Date>> {
	assertChannel(channel);
	const limit = Math.min(query.limit ?? CHANNEL_PAGE_LIMIT, CHANNEL_PAGE_LIMIT);
	const base = channelFilter(channel);
	let rows: MessageRow[];
	// limit + 1 rows: the extra one only tells whether more exist.
	if (query.before) {
		rows = await ChatMessageModel.find({
			...base,
			_id: { $lt: new ObjectId(query.before) },
		})
			.sort({ _id: -1 })
			.limit(limit + 1)
			.lean<MessageRow[]>();
	} else if (query.after) {
		rows = await ChatMessageModel.find({
			...base,
			_id: { $gt: new ObjectId(query.after) },
		})
			.sort({ _id: 1 })
			.limit(limit + 1)
			.lean<MessageRow[]>();
	} else {
		rows = await ChatMessageModel.find(base)
			.sort({ _id: -1 })
			.limit(limit + 1)
			.lean<MessageRow[]>();
	}
	const hasMore = rows.length > limit;
	rows.length = Math.min(rows.length, limit);
	if (!query.after) {
		rows.reverse();
	}
	const wantEvents = !query.before && query.eventsAfter !== undefined;
	const [{ emotes, items }, lines, players, viewers] = await Promise.all([
		shownTo(rows, viewer).then((shown) => toDtos(shown, channel, viewer)),
		pageLines(channel, query, hasMore ? rows[0] : undefined, viewer),
		// A poll also refreshes who is in the channel.
		wantEvents ? sharedChannelMembers(channel) : undefined,
		wantEvents ? viewersFor(channel, viewer) : undefined,
	]);
	return {
		cursor: {
			after: idOf(rows.at(-1)) ?? query.after ?? null,
			before: idOf(rows[0]) ?? query.before ?? null,
			eventsAfter: wantEvents
				? eventsCursor(query.eventsAfter ?? null, lines)
				: null,
		},
		emotes,
		events: lines?.events ?? [],
		hasMore,
		items,
		...(lines ? { maps: lines.maps } : {}),
		...(players ? { players } : {}),
		...(viewers ? { viewers } : {}),
	};
}

/**
 * The system lines of a read: an older page gets the ones between its oldest
 * message (or the start of history) and the message it pages below; a poll
 * gets the ones after `eventsAfter`.
 */
async function pageLines(
	channel: string,
	query: MessagesQuery,
	oldest: MessageRow | undefined,
	viewer: ChatActor | null
): Promise<TimelineLines | null> {
	if (query.before) {
		const before = await messageTime(query.before);
		return timelineIn(channel, { before, since: oldest?.createdAt }, viewer);
	}
	return query.eventsAfter
		? timelineIn(channel, { after: query.eventsAfter }, viewer)
		: null;
}

/**
 * Post a web chat message (legacy chat_post.php). `picked`: the players the
 * author chose from the @ list, mentioned when the text names them.
 */
export async function postMessage(
	actor: ChatActor,
	channel: string,
	message: string,
	picked: readonly string[] = []
): Promise<PostMessageResponse<Date>> {
	assertChannel(channel);
	if (!message) {
		throw new ChatError(400, "EMPTY_MESSAGE", "Message is empty.");
	}
	const info = await channelServerInfo(channel);
	if (!isGlobal(channel) && hasChatServerDirectory() && !info.server) {
		throw new ChatError(404, "CHANNEL_NOT_FOUND", "Unknown chat channel.");
	}
	const { mentions, notices } = await mentionsOf({
		channel,
		global: isGlobal(channel),
		message,
		picked,
		steamId: actor.steamId,
		userId: actor.userId,
		web: true,
	});
	const doc = await ChatMessageModel.create({
		channel,
		global: isGlobal(channel),
		map: info.map,
		mentions,
		message,
		serverName: info.name,
		steamId: actor.steamId,
		userId: new ObjectId(actor.userId),
		web: true,
	});
	await sendMentionNotices(notices);
	const { emotes, items } = await toDtos(
		[doc.toObject() as MessageRow],
		channel,
		actor
	);
	return { emotes, item: items[0] as ChatMessageDto };
}

/** Moderation: remove a chat message. */
export async function deleteMessage(id: string): Promise<void> {
	const { deletedCount } = await ChatMessageModel.deleteOne({
		_id: new ObjectId(id),
	});
	if (deletedCount !== 1) {
		throw new ChatError(404, "NOT_FOUND", "Message not found.");
	}
}
