// Game domain router: players-chat — owned by the players-chat domain (docs/game/ARCHITECTURE.md
// §15.2). Mounted by ../index.ts at /api/game/v1 behind the Bearer server-token
// middleware (`c.get("gameServer")`).
//
//   GET /players/:id/rank            global + national rank (fresh; refreshes the social cache)
//   GET /players/:id/today           today hub (hours, weekly rewards, news, newest items, events)
//   GET /players/:id/news            the `!news` items with their website likes (#341)
//   POST /players/:id/news/:newsId/like  like or unlike the linked website post
//                                    (trusted server, the player on it)
//   GET /players/:id/motd-link       one-time MOTD sign-in link (GET wrapper of the foundation's
//                                    POST /players/:id/motd-token for titan-api's read native;
//                                    same rules: sso capability, fresh presence, never staff)
//   GET /leaderboards/players        ?country&page&size, or ?around=<steamId64>&size (#156)
//   GET /leaderboards/playtime       ?period=week|all&page&size (#161)
//   GET /leaderboards/nations
//   GET /couples/top                 ?page&size: the `!couples` menu (#764, board order)
//   GET /players/:id/couple          the player's couple and open proposals (#764)
//   GET /players/:id/launcher        ?map: has a live Titan launcher sign-in (#45), and the names of
//                                    their outdated content packs that map uses (#1442; private read)
//   GET /events/upcoming
//   GET /events/door[/:id]           who can join an event early (#385, ./event-door.ts)
//   GET /votes/open                  open community votes, featured first (#401)
//   GET /chat/throwback              one random old line of the global chat for `!throwback` (#124)
//   GET /chat/messages               ?after&wait (long-poll ≤ 20 s)&limit
//   POST /chat/mentions              a line of this server with the players it mentions drawn by
//                                    name (#1568); stores and tells nothing
//   GET /players/random-names        ?count
//   GET /players/:id/trade-post      the player's top open trade post as phrases for `!wts` (read only)
//   GET /players/:id/guild-invites   open guild invites (#718, ./guild-invites.ts; private read)
//   POST /players/:id/guild-invites/answer  accept or decline one for that player
//   GET /players/:id/party …         party, who wants to play what, party chat (#2202, ./party.ts; private read)
//   POST /party/check                keeps the queue going for everybody on the server (./party.ts)
//   GET /players/:id/gifts           gifts that wait for the player (#1934, ./gifts.ts; private read)
//   POST /players/:id/gifts/open     opens one [value]
//   GET /players/:id/offers          trade offers sent to the player (#1935, ./offers.ts; private read)
//   GET /players/:id/guild           their guild, who of it plays now, its contracts (#1936, ./guild.ts; private read)
//   GET /players/:id/inbox           website notifications (#1933, ./inbox.ts; private read)
//   POST /players/:id/inbox/read     marks one read
//   GET /players/:id/messages        private conversations (#1967, ./private-messages.ts; private read)
//   GET /players/:id/messages/find   ?q: whom a name typed after !dm means
//   GET /players/:id/messages/:partnerId  one conversation
//   POST /players/:id/messages/:partnerId/read      marks it read up to a message
//   POST /players/:id/messages/:partnerId/send/:id  sends one typed line, once per id
//   GET /private-messages            ?after&wait (long-poll): new ones for players on this server
//   GET /players/:id/sponsor-line    the labelled sponsor line for this player, or null (#99; private read);
//                                    a line handed out is counted as shown for this server (#953)
//   GET /stats/online
import { CHAT_MENTION_MAX } from "@hype/contracts/chat";
import {
	CHAT_MESSAGE_MAX,
	CHAT_STYLED_MAX,
	ChatMessagesQuery,
	ChatThrowbackResponse,
	CouplesTopQuery,
	CouplesTopResponse,
	LeaderboardPlayersQuery,
	LeaderboardPlaytimeQuery,
	LeaderboardPlaytimeResponse,
	ObjectIdString,
	OpenVotesResponse,
	PlayerCoupleResponse,
	PlayerLauncherQuery,
	PlayerLauncherResponse,
	PlayerNewsLikeBody,
	PlayerNewsLikeResponse,
	PlayerNewsResponse,
	PlayerSponsorLineResponse,
	RandomNamesQuery,
	SteamId64,
	styledText,
	TradePostBroadcastResponse,
} from "@hype/game-contract";
import { Hono } from "hono";
import { z } from "zod";

import { validate } from "../../../lib/http";
import { describe } from "../../../lib/route-meta";
import { SITE_ORIGIN } from "../../../lib/site";
import { countGameSponsorLine } from "../../../services/ads/counts";
import { gameSponsorLine } from "../../../services/chat/sponsor-lines";
import {
	mintMotdLink,
	serverKeyHashOf,
} from "../../../services/game/core/motd";
import {
	drawOwnLine,
	pollGameChat,
} from "../../../services/game/players-chat/chat";
import {
	playerCouple,
	topCouples,
} from "../../../services/game/players-chat/couples";
import { playerLauncher } from "../../../services/game/players-chat/launcher";
import { openVotes } from "../../../services/game/players-chat/open-votes";
import { randomNames } from "../../../services/game/players-chat/random-names";
import {
	leaderboardNations,
	leaderboardPlayers,
	leaderboardPlaytime,
	onlineStats,
	todayFeed,
	upcomingEvents,
} from "../../../services/game/players-chat/reads";
import { refreshRank } from "../../../services/game/players-chat/section";
import { chatThrowback } from "../../../services/game/players-chat/throwback";
import { postBroadcastOf } from "../../../services/market/trade-post-list";
import { playerNews, setNewsLike } from "../../../services/servers/news-likes";
import {
	defaultLimit,
	type GameEnv,
	gameServer,
	longPollSlots,
	motdLinkLimit,
	perServerLimit,
	requireCapability,
} from "../auth";
import { assertPrivateRead } from "../private-reads";
import { eventDoorGameRoutes } from "./event-door";
import { giftsGameRoutes } from "./gifts";
import { guildGameRoutes } from "./guild";
import { guildInvitesGameRoutes } from "./guild-invites";
import { inboxGameRoutes } from "./inbox";
import { offersGameRoutes } from "./offers";
import { partyGameRoutes } from "./party";
import { privateMessagesGameRoutes } from "./private-messages";

/** Concurrent chat long-polls per server (the plugin keeps one open). */
const CHAT_LONG_POLLS_PER_SERVER = 4;

const playerParam = validate("param", z.object({ steamId64: SteamId64 }));
/** A line this server is about to print, and the players it matched itself. */
const ChatMentionsBody = z.object({
	/** Who wrote the line: `hear` leaves out the players who blocked them. */
	author: SteamId64.optional(),
	/** Bytes the server prints in front of the line (the tag of a !gc line). */
	before: z.number().int().min(0).max(200).default(0),
	message: z.string().min(1).max(CHAT_MESSAGE_MAX),
	players: z
		.array(z.object({ steamId: SteamId64, typed: z.string().min(1).max(128) }))
		.max(CHAT_MENTION_MAX)
		.default([]),
	styled: styledText(CHAT_STYLED_MAX),
	teamOnly: z.boolean().default(false),
});
const ChatMentionsResponse = z.object({
	/** SteamID64s of the `players` who hear their mention sound (#2013). */
	hear: z.array(z.string()),
	/** SteamID64s of the mentioned players, in order. */
	mentions: z.array(z.string()),
	/** The line to print, colour codes only. */
	styled: z.string(),
});
/** Chat shows "titan.tf/market/posts/…": the host without its scheme. */
const SCHEME = /^https?:\/\//;

export const playersChatGameRoutes = new Hono<GameEnv>()
	.get(
		"/players/:steamId64/rank",
		perServerLimit("game.rank", 120),
		playerParam,
		async (c) => c.json(await refreshRank(c.req.valid("param").steamId64))
	)
	.get(
		"/players/:steamId64/today",
		perServerLimit("game.today", 120),
		playerParam,
		async (c) => c.json(await todayFeed(c.req.valid("param").steamId64))
	)
	.get(
		"/players/:steamId64/news",
		describe({
			response: PlayerNewsResponse,
			summary: "The in-game news with the website likes (!news)",
			tags: ["game"],
		}),
		perServerLimit("game.news", 300),
		playerParam,
		async (c) => {
			c.header("cache-control", "no-store");
			const body: PlayerNewsResponse = {
				items: await playerNews(c.req.valid("param").steamId64),
			};
			return c.json(body);
		}
	)
	.post(
		"/players/:steamId64/news/:newsId/like",
		describe({
			errors: [
				{ code: "NOT_FOUND", status: 404 },
				{ code: "PLAYER_NOT_FOUND", status: 404 },
				{ code: "NOT_LIKEABLE", status: 409 },
				{ code: "NOT_PRESENT", status: 403 },
				{ code: "FORBIDDEN_CAPABILITY", status: 403 },
			],
			response: PlayerNewsLikeResponse,
			summary: "Like or unlike an in-game news post (synced with the website)",
			tags: ["game"],
		}),
		perServerLimit("game.newsLike", 120),
		validate(
			"param",
			z.object({ newsId: ObjectIdString, steamId64: SteamId64 })
		),
		validate("json", PlayerNewsLikeBody),
		async (c) => {
			const { newsId, steamId64 } = c.req.valid("param");
			// Written as the player, so only from a trusted server they are on.
			await assertPrivateRead(c, steamId64);
			const body: PlayerNewsLikeResponse = await setNewsLike(
				steamId64,
				newsId,
				c.req.valid("json").liked
			);
			return c.json(body);
		}
	)
	.get(
		"/players/:steamId64/motd-link",
		motdLinkLimit,
		requireCapability("sso"),
		playerParam,
		validate("query", z.object({ redirect: z.string().max(256).optional() })),
		async (c) => {
			c.header("cache-control", "no-store");
			return c.json(
				await mintMotdLink(
					gameServer(c),
					c.req.valid("param").steamId64,
					c.req.valid("query").redirect,
					serverKeyHashOf(c.req.header("authorization"))
				)
			);
		}
	)
	.get(
		"/leaderboards/players",
		perServerLimit("game.leaderboards", 120),
		validate("query", LeaderboardPlayersQuery),
		async (c) => c.json(await leaderboardPlayers(c.req.valid("query")))
	)
	.get(
		"/leaderboards/playtime",
		describe({
			response: LeaderboardPlaytimeResponse,
			summary: "Most time played this week or all time, 6 a page",
		}),
		perServerLimit("game.leaderboards", 120),
		validate("query", LeaderboardPlaytimeQuery),
		async (c) => {
			const body: LeaderboardPlaytimeResponse = await leaderboardPlaytime(
				c.req.valid("query")
			);
			return c.json(body);
		}
	)
	.get(
		"/couples/top",
		describe({
			response: CouplesTopResponse,
			summary: "Couples leaderboard (score, then oldest), 6 a page",
		}),
		perServerLimit("game.leaderboards", 120),
		validate("query", CouplesTopQuery),
		async (c) => {
			const { page, size } = c.req.valid("query");
			const body: CouplesTopResponse = await topCouples(page, size);
			return c.json(body);
		}
	)
	.get(
		"/players/:steamId64/couple",
		describe({
			response: PlayerCoupleResponse,
			summary: "A player's couple and open marriage proposals",
		}),
		perServerLimit("game.couple", 240),
		playerParam,
		async (c) => {
			c.header("cache-control", "no-store");
			const body: PlayerCoupleResponse = await playerCouple(
				c.req.valid("param").steamId64
			);
			return c.json(body);
		}
	)
	.get(
		"/players/:steamId64/launcher",
		describe({
			response: PlayerLauncherResponse,
			summary:
				"Whether a player has a live Titan launcher sign-in, and their outdated content packs",
		}),
		perServerLimit("game.launcher", 240),
		playerParam,
		validate("query", PlayerLauncherQuery),
		async (c) => {
			const { steamId64 } = c.req.valid("param");
			await assertPrivateRead(c, steamId64);
			c.header("cache-control", "no-store");
			const body: PlayerLauncherResponse = await playerLauncher(
				steamId64,
				c.req.valid("query").map
			);
			return c.json(body);
		}
	)
	.get(
		"/players/:steamId64/sponsor-line",
		describe({
			response: PlayerSponsorLineResponse,
			summary: "The labelled sponsor line for this player's chat, or null",
		}),
		perServerLimit("game.sponsorLine", 240),
		playerParam,
		async (c) => {
			const { steamId64 } = c.req.valid("param");
			await assertPrivateRead(c, steamId64);
			c.header("cache-control", "no-store");
			const found = await gameSponsorLine(steamId64);
			if (found) {
				await countGameSponsorLine(found.id, String(gameServer(c)._id));
			}
			const body: PlayerSponsorLineResponse = {
				line: found && {
					id: found.id,
					link: found.href.replace(SCHEME, ""),
					sponsor: found.sponsor,
					text: found.text,
				},
			};
			return c.json(body);
		}
	)
	.get(
		"/leaderboards/nations",
		perServerLimit("game.leaderboards", 120),
		async (c) => c.json({ items: await leaderboardNations() })
	)
	.get("/events/upcoming", defaultLimit, async (c) =>
		c.json({ items: await upcomingEvents() })
	)
	.get(
		"/votes/open",
		describe({
			response: OpenVotesResponse,
			summary: "Open community votes, featured first, at most 5",
		}),
		defaultLimit,
		async (c) => {
			const body: OpenVotesResponse = await openVotes();
			return c.json(body);
		}
	)
	.get(
		"/chat/throwback",
		describe({
			response: ChatThrowbackResponse,
			summary: "One random old line of the global chat, or null",
		}),
		perServerLimit("game.throwback", 10),
		async (c) => {
			c.header("cache-control", "no-store");
			const body: ChatThrowbackResponse = await chatThrowback();
			return c.json(body);
		}
	)
	.get(
		"/chat/messages",
		perServerLimit("game.chat", 240),
		longPollSlots("chat", CHAT_LONG_POLLS_PER_SERVER),
		validate("query", ChatMessagesQuery),
		async (c) => {
			const q = c.req.valid("query");
			return c.json(
				await pollGameChat(gameServer(c), {
					...q,
					signal: c.req.raw.signal,
				})
			);
		}
	)
	.post(
		"/chat/mentions",
		describe({
			response: ChatMentionsResponse,
			summary: "A chat line with the players it mentions drawn by name",
		}),
		perServerLimit("game.chatMentions", 240),
		validate("json", ChatMentionsBody),
		async (c) => {
			c.header("cache-control", "no-store");
			return c.json(await drawOwnLine(gameServer(c), c.req.valid("json")));
		}
	)
	.get(
		"/players/random-names",
		perServerLimit("game.names", 30),
		validate("query", RandomNamesQuery),
		async (c) =>
			c.json({ items: await randomNames(c.req.valid("query").count) })
	)
	.get("/stats/online", defaultLimit, async (c) => c.json(await onlineStats()))
	.get(
		"/players/:steamId64/trade-post",
		describe({
			response: TradePostBroadcastResponse,
			summary: "The player's top open trade post, as phrases for !wts",
		}),
		perServerLimit("game.tradePost", 60),
		playerParam,
		async (c) => {
			const body: TradePostBroadcastResponse = {
				post: await postBroadcastOf(
					c.req.valid("param").steamId64,
					SITE_ORIGIN.replace(SCHEME, "")
				),
			};
			return c.json(body);
		}
	)
	.route("/", giftsGameRoutes)
	.route("/", offersGameRoutes)
	.route("/", guildGameRoutes)
	.route("/", guildInvitesGameRoutes)
	.route("/", eventDoorGameRoutes)
	.route("/", inboxGameRoutes)
	.route("/", partyGameRoutes)
	.route("/", privateMessagesGameRoutes);
