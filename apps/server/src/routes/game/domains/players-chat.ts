// Game domain router: players-chat — owned by the players-chat domain (docs/game/ARCHITECTURE.md
// §15.2). Mounted by ../index.ts at /api/game/v1 behind the Bearer server-token
// middleware (`c.get("gameServer")`).
//
//   GET /players/:id/rank            global + national rank (fresh; refreshes the social cache)
//   GET /players/:id/today           today hub (hours, weekly rewards, news, newest items, events)
//   GET /players/:id/motd-link       one-time MOTD sign-in link (GET wrapper of the foundation's
//                                    POST /players/:id/motd-token for titan-api's read native;
//                                    same rules: sso capability, fresh presence, never staff)
//   GET /leaderboards/players        ?country&page&size
//   GET /leaderboards/nations
//   GET /events/upcoming
//   GET /chat/messages               ?after&wait (long-poll ≤ 20 s)&limit
//   GET /players/random-names        ?count
//   GET /players/:id/trade-post      the player's top open trade post as phrases for `!wts` (read only)
//   GET /stats/online
import {
	ChatMessagesQuery,
	LeaderboardPlayersQuery,
	RandomNamesQuery,
	SteamId64,
	TradePostBroadcastResponse,
} from "@hype/game-contract";
import { Hono } from "hono";
import { z } from "zod";

import { validate } from "../../../lib/http";
import { describe } from "../../../lib/route-meta";
import { SITE_ORIGIN } from "../../../lib/site";
import { mintMotdLink } from "../../../services/game/core/motd";
import { pollGameChat } from "../../../services/game/players-chat/chat";
import {
	leaderboardNations,
	leaderboardPlayers,
	onlineStats,
	randomNames,
	todayFeed,
	upcomingEvents,
} from "../../../services/game/players-chat/reads";
import { refreshRank } from "../../../services/game/players-chat/section";
import { postBroadcastOf } from "../../../services/market/trade-post-list";
import type { GameEnv } from "../auth";
import {
	defaultLimit,
	gameServer,
	longPollSlots,
	perServerLimit,
	requireCapability,
} from "../auth";

/** Concurrent chat long-polls per server (the plugin keeps one open). */
const CHAT_LONG_POLLS_PER_SERVER = 4;

const playerParam = validate("param", z.object({ steamId64: SteamId64 }));
/** Chat shows "titan.tf/market/posts/…": the host without its scheme. */
const SCHEME = /^https?:\/\//u;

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
					c.req.valid("query").redirect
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
