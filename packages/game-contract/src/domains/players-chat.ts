// Domain contract: players-chat — owned by the players-chat domain (ARCHITECTURE.md §15.2).
//
// Players, chat and social: name sync, Discord invite and content-pack flags,
// in-game chat (and the global "IRC" channel), bug reports, the `!divorce` of the weddings
// (the rest of the weddings: players-chat-couples.ts), the
// `playtime:*` hot counters (players-chat-playtime.ts) and the public `social`
// snapshot section (§12).
//
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import {
	cleanString,
	ObjectIdString,
	optionalText,
	SteamId64,
	styledText,
} from "../common";
import { defineEvent, defineSection } from "../registry";

/** Domain key. */
export const playersChatDomain = "players-chat" as const;

/* --------------------------------- limits ---------------------------------- */

/** Longest chat line kept (TF2 `say` is capped at 127 bytes; UTF-8 can be 4×). */
export const CHAT_MESSAGE_MAX = 255;
/** Longest styled global line (the plugin's 512-byte formatted line). */
export const CHAT_STYLED_MAX = 512;
/**
 * Notice kind of a party invite from the website (#494), `{ from, title }`:
 * the leader's name and the party's title.
 */
export const PARTY_INVITE_NOTICE = "party.invite";
/**
 * Notice kind of a message in the player's party (#2202), `{ from, text }`:
 * one line, without colour markup.
 */
export const PARTY_CHAT_NOTICE = "party.chat";
/** Longest report text (legacy `sm_reportmsg`, 256 chars). */
export const REPORT_MESSAGE_MAX = 512;
/** Report categories of the in-game `!report` menu (legacy `g_sReportReasons`). */
export const REPORT_CATEGORIES = [
	"General Bug",
	"Website Bug",
	"Map Bug",
	"Server Bug",
	"Gamemode Bug",
	"Item/Loot Bug",
	"Quest Bug",
	"Other",
] as const;

/**
 * Weekly playtime reward tiers (legacy `titan/item/function/weekly.sp`,
 * refreshed in #197): the one place they are defined. The server grants
 * `items` (legacy item ids: 2517 Epic chest, 2518 Legendary chest, 3473
 * Supply Drop Fragment) once per tier and week (`Profile.weekly[flag]`); the
 * game's reward panel and Today menu, the website's dailies and the docs
 * (progression/dailies.mdx) show `label`. `label` lists `items` in order,
 * "2x Name" for more than one (pinned by weekly-rewards.test.ts). `quality` is
 * the colour of the in-game "earned from playing N hours" chat line (#1105).
 */
export const WEEKLY_REWARD_TIERS = [
	{
		flag: "h5",
		hours: 10,
		items: [
			{ itemRef: "2517", name: "Epic Chest", quality: "Epic", qty: 1 },
			{
				itemRef: "3473",
				name: "Supply Drop Fragment",
				quality: "Legendary",
				qty: 1,
			},
		],
		key: "h10",
		label: "Epic Chest + Supply Drop Fragment",
	},
	{
		flag: "h15",
		hours: 25,
		items: [
			{
				itemRef: "2518",
				name: "Legendary Chest",
				quality: "Legendary",
				qty: 1,
			},
			{
				itemRef: "3473",
				name: "Supply Drop Fragment",
				quality: "Legendary",
				qty: 2,
			},
		],
		key: "h25",
		label: "Legendary Chest + 2x Supply Drop Fragments",
	},
	{
		flag: "h30",
		hours: 50,
		items: [
			{
				itemRef: "2518",
				name: "Legendary Chest",
				quality: "Legendary",
				qty: 1,
			},
			{ itemRef: "2517", name: "Epic Chest", quality: "Epic", qty: 1 },
			{
				itemRef: "3473",
				name: "Supply Drop Fragment",
				quality: "Legendary",
				qty: 5,
			},
		],
		key: "h50",
		label: "Legendary Chest + Epic Chest + 5x Supply Drop Fragments",
	},
] as const;

/* --------------------------------- events ---------------------------------- */

export const playersName = defineEvent({
	class: "social",
	description:
		"The player's Steam name changed in game (legacy `titan/event.sp:1204`). Clan tags are stripped by the plugin; the server keeps the newest name by `occurredAt` (an older replay never overwrites a newer one) and touches `profile`.",
	domain: "players-chat",
	emitters: ["titan-players"],
	limits: { perPlayerPerMinute: 6 },
	payload: z.object({ name: cleanString(64).pipe(z.string().min(1)) }),
	result: z.object({ applied: z.boolean() }),
	type: "players.name",
});

export const playersDiscordInvited = defineEvent({
	class: "social",
	description:
		"The Discord invite MOTD was shown once (legacy `user.discord_invited`). Idempotent flag; `first` is false when it was already set.",
	domain: "players-chat",
	emitters: ["titan-players"],
	limits: { perPlayerPerMinute: 2 },
	payload: z.object({}).strict(),
	result: z.object({ first: z.boolean() }),
	type: "players.discordInvited",
});

export const playersContentInstalled = defineEvent({
	class: "social",
	description:
		"The player joined the content-distributor server (legacy `content.sp`): sets `gameSettings.installed = true` and `gameSettings.mute = false` (per-key last-write-wins).",
	domain: "players-chat",
	emitters: ["titan-content"],
	limits: { perPlayerPerMinute: 2 },
	payload: z.object({}).strict(),
	result: z.object({ applied: z.array(z.string()) }),
	type: "players.contentInstalled",
});

/** Classes as `players.look` names them. */
export const LOOK_CLASSES = [
	"scout",
	"soldier",
	"pyro",
	"demoman",
	"heavy",
	"engineer",
	"medic",
	"sniper",
	"spy",
] as const;
/** Most worn items one look can hold (three cosmetics and the worn weapons). */
export const LOOK_ITEMS_MAX = 8;
/** Longest model path of a worn item. */
export const LOOK_MODEL_MAX = 127;
const LOOK_MODEL_RE = /^[A-Za-z0-9_./-]+$/;
const paintColour = z.number().int().min(1).max(0xff_ff_ff);

export const LookItem = z.object({
	/** Item definition index. */
	def: z.number().int().min(1).max(65_535),
	/** Unusual effect (attribute 134). */
	effect: z.number().int().min(1).max(65_535).optional(),
	/** Model under `models/`, without `.mdl`: it tells which style is worn. */
	model: z.string().max(LOOK_MODEL_MAX).regex(LOOK_MODEL_RE).optional(),
	/** Paint colour 0xRRGGBB (attribute 142). */
	paint: paintColour.optional(),
	/** The BLU colour of a team paint (attribute 261). */
	paint2: paintColour.optional(),
	quality: z.number().int().min(0).max(255).optional(),
	/** Style, when the item carries one as an attribute (542). */
	style: z.number().int().min(0).max(63).optional(),
});

export const playersLook = defineEvent({
	class: "social",
	description:
		"What a player wears as one class, read on the server a moment after they spawn: the cosmetics of their own TF2 backpack (definition index, paint, style, unusual effect, quality, model). Sent once per look: the same class in the same items is not sent again. The server keeps the last look per player and class for the profile card (newest by `occurredAt`; official servers only, so `stored` is false on community and dev servers and for an older replay). A look without cosmetics is not sent.",
	domain: "players-chat",
	emitters: ["titan-players"],
	limits: { perPlayerPerMinute: 12 },
	payload: z.object({
		class: z.enum(LOOK_CLASSES),
		items: z.array(LookItem).min(1).max(LOOK_ITEMS_MAX),
		team: z.enum(["red", "blu"]),
	}),
	result: z.object({ stored: z.boolean() }),
	type: "players.look",
});

export const ChatMessagePayload = z.object({
	/**
	 * The phrase of a chat bubble (`!cb`, titantf/titan#1776). It shows above
	 * the player's head only: it is stored for moderation and is in no chat,
	 * in game or on the website, and never relayed.
	 */
	bubble: z.boolean().default(false),
	/**
	 * A public `say` line the server offers to every titan server (auto
	 * cross-server chat, titantf/titan#813). The API relays it like a global
	 * line while the `crossServerChat` flag is on and the player is not
	 * banned, gagged or muted on the network or over the relay cap; otherwise
	 * it stays a local line. Carries `styled`.
	 */
	crossChat: z.boolean().default(false),
	/** `true` for `!gc` / `!irc` messages (cross-server "IRC" chat). */
	global: z.boolean().default(false),
	map: optionalText(128),
	message: cleanString(CHAT_MESSAGE_MAX).pipe(z.string().min(1)),
	/**
	 * Global lines: the line as the sending server's chat draws it (rank
	 * prefix, name paint, title, divider, chat paint; SayText2 colour codes
	 * only). Other servers print it after a grey "(server)" tag, so a relayed
	 * line looks exactly like local chat (titantf/titan#813).
	 */
	styled: styledText(CHAT_STYLED_MAX),
	/** 0 unassigned, 1 spectator, 2 RED, 3 BLU. `say_team` lines carry the team. */
	team: z.number().int().min(0).max(3).default(0),
	teamOnly: z.boolean().default(false),
});

export const chatMessage = defineEvent({
	class: "social",
	description:
		"A chat line typed in game (legacy `titan/chat/log.sp`). Stored as a `ChatMessage` of the server's channel with `web: false` (not `postMessage`, which is web-only). `global` lines are emitted immediately and relayed to every other server by `GET /chat/messages`; a `crossChat` line (a public line, sent at the next tick) is relayed the same way while the `crossServerChat` flag is on and the player is not banned, gagged or muted on the network or over the relay cap, else kept local. `GET /chat/messages` also gives a server, and only that server, a line without a sender when somebody opens its chat on the website (tag `titan.tf`, `services/chat/web-viewers.ts`). A `bubble` line (the phrase of a chat bubble) is stored for moderation only: no chat shows it and it is never relayed.",
	domain: "players-chat",
	emitters: ["titan-chat"],
	limits: { perPlayerPerMinute: 40, perServerPerMinute: 600 },
	payload: ChatMessagePayload,
	result: z.object({ id: ObjectIdString }),
	type: "chat.message",
});

export const SupportReportPayload = z.object({
	category: z.enum(REPORT_CATEGORIES),
	map: optionalText(128),
	message: cleanString(REPORT_MESSAGE_MAX).pipe(z.string().min(1)),
	/** MvM wave, 0 when not MvM. */
	wave: z.number().int().min(0).max(1000).default(0),
});

export const supportReport = defineEvent({
	class: "social",
	description:
		"In-game bug report (`!report` → `!reportmsg`, legacy `titan/report.sp`): creates a support ticket and a report row in one transaction (text cleaned, never interpolated into SQL) and returns the ticket number and URL.",
	domain: "players-chat",
	emitters: ["titan-chat"],
	immediate: true,
	limits: { perPlayerPerMinute: 2 },
	payload: SupportReportPayload,
	result: z.object({ ticket: z.number().int(), url: z.string() }),
	type: "support.report",
});

export const socialDivorce = defineEvent({
	class: "social",
	description:
		"`!divorce` (#764, built-in weddings, players-chat-couples.ts): removes the acting player's `Marriage` row, so the couple leaves `/couples`, the couples leaderboard, the in-game `!couples` menu and both profile couple cards, and posts one public `social.divorce` activity-feed entry. Divorcing when no marriage is recorded, or on a community or dev server (any token can start a session for anyone, so only official servers write `Marriage`), is a no-op (`removed: false`).",
	domain: "players-chat",
	emitters: ["titan-chat"],
	limits: { perPlayerPerMinute: 2 },
	payload: z.object({}).strict(),
	result: z.object({ removed: z.boolean() }),
	type: "social.divorce",
});

/* --------------------------------- sections -------------------------------- */

/** One chat prefix of `social.prefixes`; an empty text: the player has none. */
const PrefixText = z.object({
	/** Six hex digits. */
	color: z.string().max(6),
	text: z.string().max(48),
});

export const SocialSection = z.object({
	contentInstalled: z.boolean(),
	creator: z.object({ twitch: z.string(), youtube: z.string() }),
	discordInvited: z.boolean(),
	/** Open guild invites; the plugin lists and answers them (./guild-invites.ts, #718). */
	guildInvites: z.number().int(),
	/** What the chat prefixes 27 to 32 show, by the `needs` of the option (#814). */
	prefixes: z.object({
		guild: PrefixText,
		seasonBadge: PrefixText,
		seasonHigh: PrefixText,
		seasonRank: PrefixText,
		title: PrefixText,
	}),
	rank: z.object({
		country: z.string(),
		global: z.number().int(),
		globalTotal: z.number().int(),
		national: z.number().int(),
		nationalTotal: z.number().int(),
	}),
	unreadNotifications: z.number().int(),
	/** Hours (one decimal) connected during the last 7 days (incl. today). */
	weeklyHours: z.number(),
	/** Weekly reward tiers already claimed this week (10 h, 25 h, 50 h). */
	weeklyRewards: z.object({
		h10: z.boolean(),
		h25: z.boolean(),
		h50: z.boolean(),
	}),
});
export type SocialSection = z.infer<typeof SocialSection>;

export const socialSection = defineSection({
	description:
		"Public social data: unread website notifications, the count of open guild invites, creator links (set by titan.tf: approved sponsorship or staff), weekly hours and weekly reward claims, Discord/content flags, the cached (10 min) global and national rank, and the text and colour of the chat prefixes a player earns (season rank, best season place, guild tag, season badge, title).",
	domain: "players-chat",
	name: "social",
	schema: SocialSection,
	visibility: "public",
});

/* ------------------------------ read endpoints ----------------------------- */

export const RankResponse = SocialSection.shape.rank;

export const PlayerLauncherQuery = z.object({
	/** The server's map: only packs it uses are named (#1442). "" names all. */
	map: z.string().max(128).default(""),
});
export type PlayerLauncherQuery = z.infer<typeof PlayerLauncherQuery>;

/**
 * `GET /players/:id/launcher` (#45): true when the account has a live Titan
 * launcher sign-in. False says nothing about a launcher that is signed out.
 */
export const PlayerLauncherResponse = z.object({
	/**
	 * Keys of the content packs that are turned on and current in the launcher's
	 * last report (#2074), whatever the map: with "core" the player's game has
	 * the server's model files. [] without a launcher or a report.
	 */
	currentPacks: z.array(z.string()),
	launcher: z.boolean(),
	/**
	 * Names of the Titan content packs the player should update (#1442) and
	 * the map in the query uses, [] when all are current. Null when the launcher has not reported any.
	 */
	outdatedPacks: z.array(z.string()).nullable(),
});
export type PlayerLauncherResponse = z.infer<typeof PlayerLauncherResponse>;

export const LeaderboardPlayersQuery = z.object({
	/**
	 * The ranks around this player (#156): up to 5 above, the player and the
	 * rest below, `size` rows in all; `page` is ignored and `hasMore` is false.
	 */
	around: SteamId64.optional(),
	country: z.string().max(64).optional(),
	page: z.coerce.number().int().min(0).max(1000).default(0),
	size: z.coerce.number().int().min(1).max(25).default(6),
});

/** `GET /leaderboards/playtime` (#161): most time played on the network. */
export const LeaderboardPlaytimeQuery = z.object({
	page: z.coerce.number().int().min(0).max(1000).default(0),
	/** `week`: the last 7 UTC days, today included; `all`: all time. */
	period: z.enum(["all", "week"]).default("week"),
	size: z.coerce.number().int().min(1).max(25).default(6),
});

export const LeaderboardPlaytimeResponse = z.object({
	hasMore: z.boolean(),
	items: z.array(
		z.object({
			name: z.string(),
			rank: z.number().int().min(1),
			/** Seconds on a team (red, blu or spectator) in the period. */
			seconds: z.number().int().min(0),
			steamId: SteamId64,
		})
	),
});
export type LeaderboardPlaytimeResponse = z.infer<
	typeof LeaderboardPlaytimeResponse
>;

/**
 * Cursor of `GET /chat/messages`: the id of the newest line the server has
 * seen, optionally followed by its place in the API's live chat hub
 * (`<boot>.<seq>`). Plugins store and return `nextCursor` as it is.
 */
export const CHAT_RELAY_CURSOR_RE =
	/^([0-9a-f]{24})(?:\.([0-9a-f]{8}\.\d{1,15}))?$/;
/** Longest cursor (the plugin's buffer must hold it): 24 + 1 + 8 + 1 + 15. */
export const CHAT_RELAY_CURSOR_MAX = 49;

export const ChatMessagesQuery = z.object({
	after: z
		.string()
		.max(CHAT_RELAY_CURSOR_MAX)
		.regex(CHAT_RELAY_CURSOR_RE)
		.optional(),
	limit: z.coerce.number().int().min(1).max(100).default(50),
	wait: z.coerce.number().int().min(0).max(20).default(0),
});

export const RandomNamesQuery = z.object({
	count: z.coerce.number().int().min(1).max(101).default(33),
});

/**
 * `GET /players/:id/trade-post`: the player's top open trade post of the
 * website board as short phrases for the `!wts` chat line (titan-chat prints
 * "<name> is selling: <selling>. Wants: <wants>. <link>"); `post` is null
 * when they have no open post. Read only: nothing is created or moved.
 */
export const TradePostBroadcastResponse = z.object({
	post: z
		.object({
			code: z.string(),
			id: z.string(),
			/** "titan.tf/market/posts/<code>": text to read, not a clickable link. */
			link: z.string().max(96),
			selling: z.string().max(96),
			wants: z.string().max(96),
		})
		.nullable(),
});
export type TradePostBroadcastResponse = z.infer<
	typeof TradePostBroadcastResponse
>;

/**
 * `GET /players/:id/sponsor-line` (#99): the sponsor line titan-chat prints as
 * "Sponsor <sponsor>: <text> <link>". `line` is null when none runs, for a
 * Titan+ member and for a player known to be under 18. The lengths are bytes
 * and keep the whole line inside TF2's 254 byte chat line.
 */
export const PlayerSponsorLineResponse = z.object({
	line: z
		.object({
			id: z.string(),
			/** The address without "https://". */
			link: z.string().max(64),
			sponsor: z.string().max(32),
			text: z.string().max(90),
		})
		.nullable(),
});
export type PlayerSponsorLineResponse = z.infer<
	typeof PlayerSponsorLineResponse
>;

/**
 * `GET /votes/open` (#401): community votes players can vote on now, the
 * featured ones first, then the newest. titan-players names one at a time as
 * "Community vote: <title> (type !votes to vote)".
 */
export const OpenVotesResponse = z.object({
	items: z
		.array(
			z.object({
				/** Staff put it at the top of the board. */
				featured: z.boolean(),
				id: z.string(),
				title: z.string().max(128),
			})
		)
		.max(5),
});
export type OpenVotesResponse = z.infer<typeof OpenVotesResponse>;
