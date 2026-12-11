// Domain contract: players-chat — owned by the players-chat domain (ARCHITECTURE.md §15.2).
//
// Players, chat and social: name sync, Discord invite and content-pack flags,
// in-game chat (and the global "IRC" channel), bug reports, weddings, the
// `playtime:*` hot counters (weekly hours, ServerPlaytime, weekly rewards) and
// the public `social` snapshot section (§12).
//
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import {
	cleanString,
	ObjectIdString,
	optionalText,
	SteamId64,
} from "../common";
import { defineCounterPrefix, defineEvent, defineSection } from "../registry";

/** Domain key. */
export const playersChatDomain = "players-chat" as const;

/* --------------------------------- limits ---------------------------------- */

/** Longest chat line kept (TF2 `say` is capped at 127 bytes; UTF-8 can be 4×). */
export const CHAT_MESSAGE_MAX = 255;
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

/** Weekly playtime reward tiers (legacy `titan/item/function/weekly.sp`). */
export const WEEKLY_REWARD_TIERS = [
	{
		flag: "h5",
		hours: 10,
		items: [{ itemRef: "2517", qty: 1 }],
		key: "h10",
		label: "Epic Chest",
	},
	{
		flag: "h15",
		hours: 25,
		items: [{ itemRef: "2518", qty: 1 }],
		key: "h25",
		label: "Legendary Chest",
	},
	{
		flag: "h30",
		hours: 50,
		items: [
			{ itemRef: "2518", qty: 1 },
			{ itemRef: "3473", qty: 3 },
		],
		key: "h50",
		label: "Legendary Chest + 3x Supply Drop Fragments",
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

export const ChatMessagePayload = z.object({
	/** `true` for `!gc` / `!irc` messages (cross-server "IRC" chat). */
	global: z.boolean().default(false),
	map: optionalText(128),
	message: cleanString(CHAT_MESSAGE_MAX).pipe(z.string().min(1)),
	/** 0 unassigned, 1 spectator, 2 RED, 3 BLU. `say_team` lines carry the team. */
	team: z.number().int().min(0).max(3).default(0),
	teamOnly: z.boolean().default(false),
});

export const chatMessage = defineEvent({
	class: "social",
	description:
		"A chat line typed in game (legacy `titan/chat/log.sp`). Stored as a `ChatMessage` of the server's channel with `web: false` (not `postMessage`, which is web-only). `global` lines are emitted immediately and relayed to every other server by `GET /chat/messages`.",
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

export const socialWedding = defineEvent({
	class: "social",
	description:
		"Two present players married through the weddings plugin (legacy `titan/external/couple.sp`): records the couple as a `Marriage` (proposer = partner 1, since = occurredAt, score 0; any older marriage or proposal of either player is replaced, a repeat of the same couple keeps its score; official servers only — on community and dev servers the couple is not recorded) and posts one public `social.wedding` activity-feed entry per couple (a repeat within 24 h is ignored). The acting player is the accepter.",
	domain: "players-chat",
	emitters: ["titan-chat"],
	limits: { perPlayerPerMinute: 2 },
	payload: z.object({ partnerSteamId: SteamId64 }),
	referencedPlayers: (p) => [p.partnerSteamId],
	result: z.object({ posted: z.boolean() }),
	type: "social.wedding",
});

export const socialDivorce = defineEvent({
	class: "social",
	description:
		"A player divorced through the weddings plugin (its `OnDivorce` forward; the partner may be offline). Removes the player's `Marriage` row, so the couple leaves `/couples`, the couples leaderboard and both profile couple cards. Divorcing when no marriage is recorded, or on a community or dev server (any token can start a session for anyone, so only official servers write `Marriage`), is a no-op (`removed: false`).",
	domain: "players-chat",
	emitters: ["titan-chat"],
	limits: { perPlayerPerMinute: 2 },
	payload: z.object({}).strict(),
	result: z.object({ removed: z.boolean() }),
	type: "social.divorce",
});

/** Highest couple score accepted (the weddings plugin keeps an INT). */
export const COUPLE_SCORE_MAX = 2_147_483_647;

export const socialCoupleScore = defineEvent({
	class: "social",
	description:
		"The weddings plugin's couple score of a married player (`GetMarriageScore`), reported by titan-chat at disconnect and map end. The score only grows in the plugin, so the stored `Marriage.score` is raised to it (`$max`) — an older or replayed report never lowers it. A player with no recorded marriage, or a report from a community or dev server, is ignored (`updated: false`).",
	domain: "players-chat",
	emitters: ["titan-chat"],
	limits: { perPlayerPerMinute: 4 },
	payload: z.object({
		score: z.number().int().min(0).max(COUPLE_SCORE_MAX),
	}),
	result: z.object({ updated: z.boolean() }),
	type: "social.coupleScore",
});

/* --------------------------------- counters -------------------------------- */

/** Teams of `playtime:<team>` (seconds); `afk` is counted in addition to the team. */
export const PLAYTIME_KEYS = ["red", "blu", "spectator", "afk"] as const;
export type PlaytimeKey = (typeof PLAYTIME_KEYS)[number];

export const playtimeCounter = defineCounterPrefix({
	cap: { burst: 30, perDay: 86_400, perMinute: 60 },
	description:
		"Seconds connected per team (`playtime:red|blu|spectator`), added by titan-players every 10 s, plus `playtime:afk` while the idle detector says AFK (a subset of the team seconds). The handler updates `ServerPlaytime` (legacy `mostactive`), the daily buckets behind `social.weeklyHours`, and grants the weekly 10/25/50 h rewards once per week. Team seconds of one flush never exceed the flushed window, and at most 24 h count per wall-clock day.",
	domain: "players-chat",
	examples: [
		"playtime:red",
		"playtime:blu",
		"playtime:spectator",
		"playtime:afk",
	],
	prefix: "playtime",
});

/* --------------------------------- sections -------------------------------- */

export const SocialSection = z.object({
	contentInstalled: z.boolean(),
	creator: z.object({ twitch: z.string(), youtube: z.string() }),
	discordInvited: z.boolean(),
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
		"Public social data: unread website notifications, creator links (set by titan.tf: approved sponsorship or staff), weekly hours and weekly reward claims, Discord/content flags, and the cached (10 min) global and national rank.",
	domain: "players-chat",
	name: "social",
	schema: SocialSection,
	visibility: "public",
});

/* ------------------------------ read endpoints ----------------------------- */

export const RankResponse = SocialSection.shape.rank;

export const LeaderboardPlayersQuery = z.object({
	country: z.string().max(64).optional(),
	page: z.coerce.number().int().min(0).max(1000).default(0),
	size: z.coerce.number().int().min(1).max(25).default(6),
});

/**
 * Cursor of `GET /chat/messages`: the id of the newest line the server has
 * seen, optionally followed by its place in the API's live chat hub
 * (`<boot>.<seq>`). Plugins store and return `nextCursor` as it is.
 */
export const CHAT_RELAY_CURSOR_RE =
	/^(?<lastId>[0-9a-f]{24})(?:\.(?<hubCursor>[0-9a-f]{8}\.\d{1,15}))?$/u;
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
