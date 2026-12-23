/**
 * Chat package contracts (cross-server chat, emotes, LFG, couples) shared by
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
	EMOTE_DESCRIPTION_MAX,
	EMOTE_NAME_MAX,
	EMOTE_NAME_RE,
	isValidChannel,
	LFG_DESCRIPTION_MAX,
	LFG_MAX_TAGS,
	LFG_PLAYERS_DEFAULT,
	LFG_PLAYERS_MAX,
	LFG_PLAYERS_MIN,
	LFG_TITLE_MAX,
} from "./chat-limits";
import type { FlairLoadout } from "./flair-catalog";
import type { NameTags } from "./name-tags";
import type { PageResult, SearchedPage } from "./pagination";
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
	LFG_DESCRIPTION_MAX,
	LFG_MAX_TAGS,
	LFG_PLAYERS_DEFAULT,
	LFG_PLAYERS_MAX,
	LFG_PLAYERS_MIN,
	LFG_TITLE_MAX,
} from "./chat-limits";

/* -------------------------------- constants ------------------------------- */

// Zod-free limits and isValidChannel live in ./chat-limits (client bundles
// import them there).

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

/** `POST /api/chat/lfg` (tags are checked against the server's tag list). */
export const createPartyBodySchema = z.object({
	description: z.string().max(LFG_DESCRIPTION_MAX).default(""),
	players: z
		.number()
		.int()
		.min(LFG_PLAYERS_MIN)
		.max(LFG_PLAYERS_MAX)
		.default(LFG_PLAYERS_DEFAULT),
	tags: z.array(z.string().max(64)).max(LFG_MAX_TAGS).default([]),
	title: z.string().trim().min(1, "Title is required").max(LFG_TITLE_MAX),
	voice: z.boolean().default(false),
});
export type CreatePartyBody = z.input<typeof createPartyBodySchema>;

/** `POST /api/chat/lfg/invites`: invite a player to the caller's open party. */
export const partyInviteBodySchema = z.object({
	steamId: z.string().regex(/^\d{17}$/u, "Invalid SteamID64"),
});

/** `already`: the player has an invite to this party; nothing was sent. */
export const partyInviteResponseSchema = z.object({
	partyId: z.string(),
	status: z.enum(["invited", "already"]),
	title: z.string(),
});
export type PartyInviteResponse = z.infer<typeof partyInviteResponseSchema>;

/* ---------------------------------- DTOs ---------------------------------- */

export type ChatBadge = "root" | "admin" | "mod" | "plus" | null;

/** `contributor` and `guild`: the marks beside the name (#766). */
export interface ChatAuthor extends PlayerMarkFields {
	avatar: string;
	badge: ChatBadge;
	/** True while it is this player's birthday in their own time zone. */
	birthday?: boolean;
	/** Equipped flair ids (`null` when nothing is worn). */
	flair?: FlairLoadout | null;
	level: number;
	/** CSS bucket for the level pill (legacy `lvl_N`). */
	levelBucket: number;
	name: string;
	/** Hex colour without "#" (legacy namecolor_site), "" for default. */
	nameColor: string;
	/** Rebirths so far: the R mark beside the level (#675). Absent without one. */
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
	/** Author display name. */
	author: string;
	/** Message text, cut to {@link CHAT_PREVIEW_MAX} characters. */
	message: string;
	mine: boolean;
}

/** `GET /api/chat/channels`. */
export interface ChannelList<D = string> {
	channels: ChatChannel<D>[];
	/** Emote images used in the previews (token name → URL). */
	emotes: Record<string, string>;
	global: { players: number; slots: number };
}

/** A player a line mentions, as the server found them (titantf/titan#1568). */
export interface ChatMention {
	/** Characters of `message` it takes, "@" included. */
	length: number;
	/** The name the player has now. */
	name: string;
	/** Place of the "@" in `message`. */
	start: number;
	steamId: string;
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
	/**
	 * Set in the global channel ("X joined <server>.") and for a hop, null per
	 * server ("X joined.").
	 */
	serverName: string | null;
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
	/**
	 * Global channel only: the server, for "<name> changed map to <map>" and
	 * its Connect link.
	 */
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

/** `GET /api/chat/stream` query. `live` is a cursor from {@link ChatCursor.live}. */
export const streamQuerySchema = z.object({
	channel: channelSchema,
	live: z.string().max(64).optional(),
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
 *   {@link OpenChannelResponse.players}); sent when the stream opens and
 *   whenever it changes. It replaces the client's list.
 * - `ping`: the heartbeat, every 15 s. A client that hears nothing, not even
 *   a ping, for much longer holds a dead connection and opens a new one.
 */
export interface ChatStreamEvents<D = string> {
	blocks: { hidden: string[] };
	delete: { id: string };
	/** A map started on the channel's server (in Global: a public server's new map). */
	map: { item: ChatMapChange<D> };
	members: { players: ChatAuthor[] };
	message: { emotes: Record<string, string>; item: ChatMessage<D> };
	ping: Record<string, never>;
	presence: { item: ChatPresence<D> };
	ready: { live: string; resumed: boolean };
	reset: { live: string };
	typing: { name: string; steamId: string };
}
export type ChatStreamEventName = keyof ChatStreamEvents;

/** `GET /api/chat/channels/:channel`. */
export interface OpenChannelResponse<D = string> {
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
	 * website.
	 */
	players: ChatAuthor[];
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
	items: EmoteItem<D>[];
	quota: EmoteQuota | null;
}

/** `POST /api/chat/emotes`. */
export interface CreatedEmote {
	id: string;
	name: string;
}

/** `POST /api/chat/emotes/:id/favourite`. */
export interface FavouriteResponse<D = string> {
	favouritedAt: D;
}

export interface LfgParty<D = string> {
	createdAt: D;
	description: string;
	expiresAt: D;
	id: string;
	leader: ChatAuthor;
	players: number;
	tags: string[];
	title: string;
	voice: boolean;
}

/** `GET /api/chat/lfg?cursor=&limit=`. */
export type LfgPartiesResponse<D = string> = SearchedPage<LfgParty<D>>;

/** `GET /api/chat/lfg/tags`. */
export interface LfgTagsResponse {
	groups: { label: string; tags: readonly string[] }[];
	players: { default: number; max: number; min: number };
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
