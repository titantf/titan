/**
 * Chat package contracts (cross-server chat, emotes, couples) shared by
 * the server (validation, DTO shapes) and the web / native clients (types).
 *
 * Date fields are generic: the server builds DTOs with `Date`, clients read
 * the JSON-serialised ISO strings (the default type argument).
 */
import { z } from "zod";

import {
	CHAT_MENTION_MAX,
	CHAT_MESSAGE_MAX,
	CHAT_PREVIEW_MAX,
	type ChatReadMarks,
	EMOTE_DESCRIPTION_MAX,
	EMOTE_NAME_MAX,
	EMOTE_NAME_RE,
	isValidChannel,
} from "./chat-limits";
import type { FlairLoadout } from "./flair-catalog";
import type { LeaveReason } from "./leave-reasons";
import type { NameTags } from "./name-tags";
import type { PageResult } from "./pagination";
import type { PlayerMarkFields } from "./player-marks";
import type { TitleRef } from "./titles-catalog";

export {
	CHAT_MENTION_MAX,
	CHAT_MESSAGE_MAX,
	CHAT_PREVIEW_MAX,
	CHAT_TYPING_SEND_SECONDS,
	CHAT_TYPING_VISIBLE_SECONDS,
	EMOTE_DESCRIPTION_MAX,
	EMOTE_NAME_MAX,
	EMOTE_NAME_RE,
	GLOBAL_CHANNEL,
	isValidChannel,
} from "./chat-limits";

/* -------------------------------- constants ------------------------------- */

// Zod-free limits and isValidChannel: ./chat-limits (client bundles use that).

/* --------------------------------- schemas -------------------------------- */

export const channelSchema = z
	.string()
	.trim()
	.min(1)
	.max(260)
	.refine(isValidChannel, "Invalid channel");

/** `POST /api/chat/messages`. Longer input is normalised, then cut to {@link CHAT_MESSAGE_MAX}. */
export const postMessageBodySchema = z.object({
	channel: channelSchema,
	/**
	 * Players picked from the @ list (SteamID64s). Only a hint: the server
	 * mentions them when the text names them.
	 */
	mentions: z
		.array(z.string().regex(/^\d{17}$/u, "Invalid SteamID64"))
		.max(CHAT_MENTION_MAX)
		.optional(),
	message: z
		.string()
		.min(1)
		.max(CHAT_MESSAGE_MAX * 2),
});
export type PostMessageBody = z.infer<typeof postMessageBodySchema>;

/** `POST /api/chat/emotes`. */
export const createEmoteBodySchema = z.object({
	description: z.string().max(EMOTE_DESCRIPTION_MAX).default(""),
	image: z
		.url({ error: "Image must be an https:// URL", protocol: /^https$/ })
		.max(500),
	name: z
		.string()
		.trim()
		.transform((s) => s.replaceAll(":", ""))
		.pipe(
			z
				.string()
				.min(1, "Name is required")
				.max(EMOTE_NAME_MAX)
				.regex(EMOTE_NAME_RE, "Letters and numbers only")
		),
});
export type CreateEmoteBody = z.input<typeof createEmoteBodySchema>;

/* ---------------------------------- DTOs ---------------------------------- */

export type ChatBadge = "root" | "admin" | "mod" | "plus" | null;

/** `contributor` and `guild`: the marks beside the name (#766). */
export interface ChatAuthor extends PlayerMarkFields {
	avatar: string;
	/** AFK in the game right now; only in a channel's member list (#200). */
	away?: boolean;
	badge: ChatBadge;
	/** True while it is this player's birthday in their own time zone. */
	birthday?: boolean;
	discordUsername?: string; // beside a name from Discord that differs (#2003)
	/** Equipped flair ids (`null` when nothing is worn). */
	flair?: FlairLoadout | null;
	level: number;
	/** CSS bucket for the level pill (legacy `lvl_N`). */
	levelBucket: number;
	name: string;
	/** Hex colour without "#" (legacy namecolor_site), "" for default. */
	nameColor: string;
	/** Titan+ rainbow name (#168), absent when off. */
	rainbowName?: boolean;
	/** Rebirths so far, for the badge window (#1916). Absent without one. */
	rebirths?: number;
	steamId: string;
	/** Name tags of the active loadout preset (`null` when none is worn). */
	tags?: NameTags | null;
	/** The title they hold right now (titles-catalog), absent without one. */
	title?: TitleRef | null;
	userId: string | null;
}

export interface ChatChannel<D = string> {
	connecting: number;
	countryId: string;
	flagId: string;
	/** "global" or "ip:port". */
	id: string;
	/** Clickable (legacy: dead servers are greyed out and not joinable). */
	joinable: boolean;
	kind: "global" | "server";
	/** Newest message of the channel (the list row's preview), null when empty. */
	last: ChatChannelLast<D> | null;
	map: string;
	name: string;
	online: boolean;
	players: number;
	slots: number;
}

/** Preview of a channel's newest message. */
export interface ChatChannelLast<D = string> {
	at: D;
	author: string;
	/** Message text, cut to {@link CHAT_PREVIEW_MAX} characters. */
	message: string;
	mine: boolean;
}

/** `GET /api/chat/channels`. */
export interface ChannelList<D = string> extends ChatReadMarks<D> {
	channels: ChatChannel<D>[];
	/** Emote images used in the previews (token name → URL). */
	emotes: Record<string, string>;
	global: { players: number; slots: number };
	/** Stream cursor from before the read: the list's stream starts there. */
	live: string;
}

/** A player a line mentions, as the server found them (titantf/titan#1568). */
export interface ChatMention {
	/** Staff or Titan+ mark. Absent without one. */
	badge?: ChatBadge;
	/** Characters of `message` it takes, "@" included. */
	length: number;
	/** The name the player has now. */
	name: string;
	/** Their name colour, hex without "#". Absent without one. */
	nameColor?: string;
	/** Titan+ of their own beside a staff badge (#1502); absent without. */
	plus?: boolean;
	/** Place of the "@" in `message`. */
	start: number;
	steamId: string;
	/** Name tags they wear. Absent without any. */
	tags?: NameTags | null;
}

export interface ChatMessage<D = string> {
	author: ChatAuthor;
	channel: string;
	createdAt: D;
	id: string;
	map: string;
	/** The players the line mentions, in order. Absent without any. */
	mentions?: ChatMention[];
	message: string;
	mine: boolean;
	/** Server label (prefix-stripped in the global channel). */
	serverName: string;
	web: boolean;
}

/**
 * A system line about players of the public servers (titantf/titan#1569):
 * joined, left, or moved from one server to another.
 */
export interface ChatPresence<D = string> {
	at: D;
	/** The player; in a combined line one of them. */
	author: ChatAuthor;
	/** A combined line ("5 players joined <server>"): how many players. */
	count?: number;
	/** A hop: the server they moved from. */
	from?: string;
	id: string;
	kind: "join" | "leave" | "hop";
	/** A leave: why, when it is known (`leaveReasonText`). */
	reason?: LeaveReason;
	/**
	 * Set in the global channel ("X joined <server>.") and for a hop, null per
	 * server ("X joined.").
	 */
	serverName: string | null;
	/**
	 * Joined the server's chat on the website, not the game
	 * (titantf/titan#842): they are no player. Absent on every other line.
	 */
	web?: boolean;
}

/**
 * Who has a server's chat open on the website (titantf/titan#842). In Global:
 * how many people on the website have a private profile, `people` is empty.
 */
export interface ChatViewers {
	/** All of them, each person once however many tabs they have open. */
	count: number;
	/** The ones who can be named, by name: a private profile only counts. */
	people: ChatAuthor[];
}

/**
 * A map started on a server. A server channel shows each start of its server
 * as a marker between the lines; the global channel shows the real changes
 * of the public servers (a new map, rate-limited) as a line with `server`.
 */
export interface ChatMapChange<D = string> {
	/** When the map started. */
	at: D;
	id: string;
	/** BSP name, `pl_upward`. */
	map: string;
	/** Game mode from the map's prefix (`Payload`), null when unknown. */
	mode: string | null;
	/** The server is about to load the map ("is changing to"); it did not start yet. */
	phase?: "changing";
	/** Global channel only: the server, for the line's text and its Connect link. */
	server?: ChatMapChangeServer;
	/** Map picture from the map database, null when it has none. */
	thumbnail: { tint: string | null; url: string } | null;
}

/** The server of a map change line in the global channel. */
export interface ChatMapChangeServer {
	/** `steam://connect/<host:port>`. */
	connectUrl: string;
	/** Display name as Global shows it (`HK x1000`). */
	name: string;
}

/**
 * Live-chat polling cursors. Chat is a bidirectional stream (poll forward
 * with `after`, page back with `before`), so it uses its own cursor pair
 * instead of the one-directional `CursorPage`.
 */
export interface ChatCursor<D = string> {
	after: string | null;
	before: string | null;
	eventsAfter: D | null;
	/**
	 * Position in the live stream at the time of the read (`GET /api/chat/stream?live=`):
	 * the stream replays what happened after it. Only set when a channel is opened.
	 */
	live?: string | null;
}

/** `POST /api/chat/typing`: the viewer is typing in `channel`. */
export const typingBodySchema = z.object({ channel: channelSchema });
export type TypingBody = z.infer<typeof typingBodySchema>;

/**
 * `live`: a cursor from {@link ChatCursor.live}. `viewer`: the user counts in
 * {@link ChatViewers}. `list`: only what the channel list draws (#2036).
 */
export const streamQuerySchema = z.object({
	channel: channelSchema,
	list: z.literal("1").optional(),
	live: z.string().max(64).optional(),
	viewer: z.literal("1").optional(),
});

/**
 * Events of the live stream (`GET /api/chat/stream`, Server-Sent Events). The
 * SSE `event:` field is the key, `data:` is the JSON value.
 *
 * - `ready`: first event of every connection. `resumed: false` means the
 *   stream could not replay from the client's cursor, so the client reloads
 *   the channel (`GET /api/chat/channels/:channel`) and keeps listening.
 * - `reset`: the server lost its place mid-stream; reload the channel.
 * - `blocks`: the viewer blocked or unblocked someone. `hidden` holds the
 *   SteamID64s of everyone they block now: lines by these players leave the
 *   channel, lines by anyone unblocked can be read again.
 * - `members`: everyone in the channel now (see
 *   {@link OpenChannelResponse.players} and `viewers`); sent when the stream
 *   opens and whenever it changes. It replaces the client's list.
 * - `ping`: the heartbeat, every 15 s. A client that hears nothing, not even
 *   a ping, for much longer holds a dead connection and opens a new one.
 */
export interface ChatStreamEvents<D = string> {
	blocks: { hidden: string[] };
	delete: { id: string };
	/** A map started on the channel's server (in Global: a public server's new map). */
	map: { item: ChatMapChange<D> };
	members: { players: ChatAuthor[]; viewers?: ChatViewers };
	message: { emotes: Record<string, string>; item: ChatMessage<D> };
	ping: Record<string, never>;
	presence: { item: ChatPresence<D> };
	ready: { live: string; resumed: boolean };
	reset: { live: string };
	typing: { name: string; steamId: string };
}
export type ChatStreamEventName = keyof ChatStreamEvents;

/** `GET /api/chat/channels/:channel`. */
export interface OpenChannelResponse<D = string> extends ChatReadMarks<D> {
	channel: { id: string; map: string; name: string };
	cursor: ChatCursor<D>;
	emotes: Record<string, string>;
	/** Joins, leaves and hops from the oldest of `items` up to now, oldest first. */
	events?: ChatPresence<D>[];
	hasMore: boolean;
	items: ChatMessage<D>[];
	/**
	 * Map starts from the oldest of `items` up to now, oldest first (in the
	 * global channel: the servers' map change lines).
	 */
	maps?: ChatMapChange<D>[];
	/**
	 * Everyone in the channel, by name: the players on its server; in the
	 * global channel every player on a server plus everyone online on the
	 * website whose profile is not private.
	 */
	players: ChatAuthor[];
	/**
	 * A server channel: who has it open on the website and is not playing there.
	 * The global channel: who `players` leaves out, absent without anybody.
	 */
	viewers?: ChatViewers;
}

/** `GET /api/chat/messages`. */
export interface MessagesResponse<D = string> {
	cursor: ChatCursor<D>;
	emotes: Record<string, string>;
	/** Joins, leaves and hops, oldest first: the same span as `maps`. */
	events: ChatPresence<D>[];
	hasMore: boolean;
	items: ChatMessage<D>[];
	/**
	 * Map starts, oldest first: in the span of an older page (`before`), or
	 * after `eventsAfter` in a poll (in the global channel: the servers' map
	 * change lines).
	 */
	maps?: ChatMapChange<D>[];
	/** A poll (`eventsAfter`): everyone in the channel now, as when it was opened. */
	players?: ChatAuthor[];
	/** With `players`: as in {@link OpenChannelResponse.viewers}. */
	viewers?: ChatViewers;
}

/** `POST /api/chat/messages`. */
export interface PostMessageResponse<D = string> {
	emotes: Record<string, string>;
	item: ChatMessage<D>;
}

export interface EmoteItem<D = string> {
	createdAt: D;
	creator: ChatAuthor;
	/** Creator may delete until this time (null when not the viewer's emote). */
	deletableUntil: D | null;
	description: string;
	favouritedAt: D | null;
	favourites: number;
	id: string;
	image: string;
	isFavourite: boolean;
	mine: boolean;
	name: string;
}

export interface EmoteQuota {
	limit: number;
	used: number;
}

/** `GET /api/chat/emotes` (the whole catalogue: the picker needs every emote). */
export interface EmotesResponse<D = string> {
	/** Approved emotes only: what everybody can use. */
	items: EmoteItem<D>[];
	quota: EmoteQuota | null;
	/** Waiting for approval: the viewer's own, or all of them for staff. */
	waiting: EmoteItem<D>[];
}

/** `POST /api/chat/emotes`. */
export interface CreatedEmote {
	id: string;
	name: string;
	/** It waits for staff to approve it: nobody can use it yet. */
	waiting: boolean;
}

/** `POST /api/chat/emotes/:id/favourite`. */
export interface FavouriteResponse<D = string> {
	favouritedAt: D;
}

export interface Couple<D = string> {
	id: string;
	partners: [ChatAuthor, ChatAuthor];
	rank: number;
	score: number;
	/** Seconds both partners played on the same server (tracked in game since #764). */
	seconds: number;
	since: D;
}

/** `GET /api/chat/couples?page=&limit=`. */
export type CouplesResponse<D = string> = PageResult<Couple<D>>;

/** `GET /api/chat/couples/:steamId`. */
export interface CoupleOfResponse<D = string> {
	couple: Couple<D> | null;
}

/** `{ ok: true }` acknowledgement of deletes. */
export interface OkResponse {
	ok: true;
}
