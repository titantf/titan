// Game domain router: players-chat — owned by the players-chat domain (docs/game/ARCHITECTURE.md
// §15.2). Mounted by ../index.ts at /api/game/v1 behind the Bearer server-token
// middleware (`c.get("gameServer")`).
//
//   GET /players/:id/rank            global + national rank (fresh; refreshes the social cache)
//   GET /players/:id/today           today hub (hours, weekly rewards, news, newest items, events)
//   GET /players/:id/motd-link       one-time MOTD sign-in link (GET wrapper of the foundation's
//                                    POST /players/:id/motd-token for titan-api's read native;
//                                    same rules: sso capability, fresh presence, never staff)
//   GET /leaderboards/players        ?country&page&size, or ?around=<steamId64>&size (#156)
//   GET /leaderboards/playtime       ?period=week|all&page&size (#161)
//   GET /leaderboards/nations
//   GET /couples/top                 ?page&size: the `!couples` menu (#764, board order)
//   GET /players/:id/couple          the player's couple and open proposals (#764)
//   GET /players/:id/launcher        has a live Titan launcher sign-in (#45), and the names of
//                                    their outdated content packs (#1442; private read)
//   GET /events/upcoming
//   GET /chat/messages               ?after&wait (long-poll ≤ 20 s)&limit
//   GET /players/random-names        ?count
//   GET /players/:id/trade-post      the player's top open trade post as phrases for `!wts` (read only)
//   GET /players/:id/sponsor-line    the labelled sponsor line for this player, or null (#99; private read)
//   GET /stats/online
import {
	ChatMessagesQuery,
	CouplesTopQuery,
	CouplesTopResponse,
	LeaderboardPlayersQuery,
	LeaderboardPlaytimeQuery,
	LeaderboardPlaytimeResponse,
	PlayerCoupleResponse,
	PlayerLauncherResponse,
	PlayerSponsorLineResponse,
	RandomNamesQuery,
	SteamId64,
	TradePostBroadcastResponse,
} from "@hype/game-contract";
import { Hono } from "hono";
import { z } from "zod";

import { validate } from "../../../lib/http";
import { describe } from "../../../lib/route-meta";
import { SITE_ORIGIN } from "../../../lib/site";
import { gameSponsorLine } from "../../../services/chat/sponsor-lines";
import {
	mintMotdLink,
	serverKeyHashOf,
} from "../../../services/game/core/motd";
import { pollGameChat } from "../../../services/game/players-chat/chat";
import {
	playerCouple,
	topCouples,
} from "../../../services/game/players-chat/couples";
import { playerLauncher } from "../../../services/game/players-chat/launcher";
import {
	leaderboardNations,
	leaderboardPlayers,
	leaderboardPlaytime,
	onlineStats,
	randomNames,
	todayFeed,
	upcomingEvents,
} from "../../../services/game/players-chat/reads";
import { refreshRank } from "../../../services/game/players-chat/section";
import { postBroadcastOf } from "../../../services/market/trade-post-list";
import {
	defaultLimit,
	type GameEnv,
	gameServer,
	longPollSlots,
	perServerLimit,
	requireCapability,
} from "../auth";
import { assertPrivateRead } from "../private-reads";

/** Concurrent chat long-polls per server (the plugin keeps one open). */
const CHAT_LONG_POLLS_PER_SERVER = 4;

const playerParam = validate("param", z.object({ steamId64: SteamId64 }));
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
		"/players/:steamId64/motd-link",
		defaultLimit,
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
		async (c) => {
			const { steamId64 } = c.req.valid("param");
			await assertPrivateRead(c, steamId64);
			c.header("cache-control", "no-store");
			const body: PlayerLauncherResponse = await playerLauncher(steamId64);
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
	);
