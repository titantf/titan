// Work package: stats
//
// Statistics, leaderboards, legacy Novus MvM stats, summer challenge.
// Mounted at /api/stats by ./index.ts (pre-wired). All reads are public
// except the personal MvM history (signed in) and the research data (mod+).
import type {
	AroundYou,
	BountyBoard,
	CasinoRow,
	DodgeballRow,
	OverallRow,
} from "@hype/contracts/stats";
import type {
	PlayerStanding,
	RegionStandings,
	ScopedActivityLeaderboard,
	ScopedLeaderboard,
} from "@hype/contracts/stats-regions";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	cacheFor,
	currentProfile,
	rateLimit,
	requireRole,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { readItemCount } from "../services/inventory";
import { activityLeaderboard } from "../services/stats/activity-leaderboard";
import { bountyBoard } from "../services/stats/bounty-board";
import {
	BRIEF_STALE_MS,
	cached,
	clearCache,
	STALE_MS,
} from "../services/stats/cache";
import { casinoLeaderboard } from "../services/stats/casino-leaderboard";
import {
	dodgeballLeaderboard,
	overallLeaderboard,
} from "../services/stats/leaderboards";
import { overallAround } from "../services/stats/overall-around";
import { playerStanding } from "../services/stats/player-standing";
import { type Scope, scopeKey, scopeOf } from "../services/stats/scope";
import {
	countryStandings,
	describeScope,
	regionStandings,
} from "../services/stats/standings";
import { dropHeldStandings } from "../services/stats/standings-store";
import {
	getStatisticsSnapshot,
	randomAvatars,
	refreshStatisticsOnce,
	STATISTICS_TIME_ZONE,
} from "../services/stats/statistics";
import { disconnectClusters } from "../services/stats/statistics-servers";
import { worldMap } from "../services/stats/worldmap";
import { arcadeBoardRoutes } from "./stats/arcade-boards";
import { deathrunRoutes } from "./stats/deathrun";
import { missionTimeRoutes } from "./stats/mission-times";
import {
	activityResponse,
	bountiesResponse,
	casinoResponse,
	countriesResponse,
	dodgeballResponse,
	overallAroundResponse,
	overallQuery,
	overallResponse,
	regionsResponse,
	scopeQuery,
	standingResponse,
} from "./stats/schemas";
import { publicCache, SCOPE_ERRORS, withNameTags } from "./stats/shared";
import { timeAndWealthRoutes } from "./stats/time-and-wealth";

/** Public aggregates are cached in-process for this long. */
const TTL_MS = 5 * 60_000;
const limitQuery = (def: number, max: number) =>
	z.object({ limit: z.coerce.number().int().min(1).max(max).default(def) });

/** The overall board is cached at this length per scope and cut to `?limit=`. */
const OVERALL_MAX = 100;

/**
 * A player board of everyone, a region or a country: the rows and the scope
 * with its player count, cached per scope. `rows` is a deprecated alias of
 * `items` (until 2027-01-31).
 */
function scopedBoard<Row>(
	name: string,
	scope: Scope,
	load: () => Promise<Row[]>
): Promise<ScopedLeaderboard<Row>> {
	return cached(
		`lb:${name}:${scopeKey(scope)}`,
		TTL_MS,
		async () => {
			const [items, info] = await Promise.all([load(), describeScope(scope)]);
			return { items, rows: items, scope: info };
		},
		STALE_MS
	);
}

/**
 * The player boards take `?region=<id>` or `?country=<ISO2>` (at most one):
 * ranks then run from 1 inside that scope. Which region a player is in is
 * decided by the country on their profile (@hype/contracts/player-regions).
 */
const leaderboardRoutes = new Hono<AppEnv>()
	.route("/", timeAndWealthRoutes)
	.route("/", missionTimeRoutes)
	.route("/", arcadeBoardRoutes)
	.route("/", deathrunRoutes)
	/** GET /leaderboards/overall?limit=10 — top players by score (leaderboards.php). */
	.get(
		"/overall",
		describe({
			description:
				"Everyone, or one region (?region=sea) or country (?country=SG). Scoped rows also carry globalRank.",
			errors: SCOPE_ERRORS,
			response: overallResponse,
			summary: "Top players by XP",
			tags: ["stats"],
		}),
		validate("query", overallQuery),
		async (c) => {
			const { limit, ...where } = c.req.valid("query");
			const scope = scopeOf(where);
			const board = await scopedBoard("overall", scope, async () =>
				withNameTags(await overallLeaderboard(OVERALL_MAX, scope))
			);
			const items = board.items.slice(0, limit);
			const body: ScopedLeaderboard<OverallRow> = {
				items,
				rows: items,
				scope: board.scope,
			};
			publicCache(c);
			return c.json(body);
		}
	)
	/** GET /leaderboards/overall/around: the signed-in player's place on the overall board with the players next to them. */
	.get(
		"/overall/around",
		describe({
			description:
				"Up to 5 players above the signed-in player, their own row, then the players below: 10 rows, fewer at the top or bottom of the board. Same order and ranks as the overall board in the same scope (?region= or ?country=); empty when the player is not in that scope.",
			errors: SCOPE_ERRORS,
			response: overallAroundResponse,
			summary: "Players around you on the XP board",
			tags: ["stats"],
		}),
		validate("query", scopeQuery),
		requireUser,
		rateLimit({ key: "stats.around", max: 30, windowMs: 60_000 }),
		async (c) => {
			const scope = scopeOf(c.req.valid("query"));
			const items = await withNameTags(
				await overallAround(currentProfile(c), scope)
			);
			const body: AroundYou<OverallRow> = { items };
			return c.json(body);
		}
	)
	/** GET /leaderboards/activity — top 25 by posts + threads with the social score (activity.php). */
	.get(
		"/activity",
		describe({
			errors: SCOPE_ERRORS,
			response: activityResponse,
			summary: "Most active community members (top 25)",
			tags: ["stats"],
		}),
		validate("query", scopeQuery),
		async (c) => {
			const scope = scopeOf(c.req.valid("query"));
			const body: ScopedActivityLeaderboard = await cached(
				`lb:activity:${scopeKey(scope)}`,
				TTL_MS,
				async () => {
					const [board, info] = await Promise.all([
						activityLeaderboard(25, scope),
						describeScope(scope),
					]);
					await withNameTags(board.items);
					return { ...board, scope: info };
				},
				STALE_MS
			);
			publicCache(c);
			return c.json(body);
		}
	)
	/** GET /leaderboards/casino — coinflip/jackpot/safe/lottery records of the top 25 by arcade wins (casino.php). */
	.get(
		"/casino",
		describe({
			errors: SCOPE_ERRORS,
			response: casinoResponse,
			summary: "Casino records of the top 25 players by arcade wins",
			tags: ["stats"],
		}),
		validate("query", scopeQuery),
		async (c) => {
			const scope = scopeOf(c.req.valid("query"));
			const body: ScopedLeaderboard<CasinoRow> = await scopedBoard(
				"casino",
				scope,
				async () => withNameTags(await casinoLeaderboard(25, scope))
			);
			publicCache(c);
			return c.json(body);
		}
	)
	/** GET /leaderboards/bounties: open bounties, top hunters and the latest collected ones. */
	.get(
		"/bounties",
		describe({
			description:
				"Open bounties by target (biggest total first, as in-game `!bounty`), the 25 players who collected the most bounty credits, and the 15 latest kills that collected one. Amounts are credits in cents.",
			response: bountiesResponse,
			summary: "Bounty board",
			tags: ["stats"],
		}),
		async (c) => {
			const body: BountyBoard = await cached(
				"lb:bounties",
				TTL_MS,
				async () => {
					const board = await bountyBoard();
					await withNameTags([
						...board.wanted,
						...board.hunters,
						...board.recent.flatMap((r) => [
							{ player: r.hunter },
							{ player: r.target },
						]),
					]);
					return board;
				}
			);
			publicCache(c);
			return c.json(body);
		}
	)
	/** GET /leaderboards/countries: countries against each other (countries.php). */
	.get(
		"/countries",
		describe({
			description:
				"One row per country with players: totals, average XP and the best player. Most total XP first.",
			response: countriesResponse,
			summary: "Country standings",
			tags: ["stats"],
		}),
		async (c) => {
			const rows = await countryStandings();
			publicCache(c);
			// `rows` is a deprecated alias of `items` (until 2027-01-31).
			return c.json({ items: rows, rows });
		}
	)
	/** GET /leaderboards/regions: regions against each other. */
	.get(
		"/regions",
		describe({
			description:
				"Every player region with its players, total and average XP and best player. Most total XP first.",
			response: regionsResponse,
			summary: "Region standings",
			tags: ["stats"],
		}),
		async (c) => {
			const body: RegionStandings = { items: await regionStandings() };
			publicCache(c);
			return c.json(body);
		}
	)
	/** GET /leaderboards/dodgeball — Dodgeball League (dbl.php). */
	.get(
		"/dodgeball",
		describe({
			errors: SCOPE_ERRORS,
			response: dodgeballResponse,
			summary: "Dodgeball League (top 25 by season 1 rating)",
			tags: ["stats"],
		}),
		validate("query", scopeQuery),
		async (c) => {
			const scope = scopeOf(c.req.valid("query"));
			const body: ScopedLeaderboard<DodgeballRow> = await scopedBoard(
				"dodgeball",
				scope,
				async () => withNameTags(await dodgeballLeaderboard(25, scope))
			);
			publicCache(c);
			return c.json(body);
		}
	)
	/** GET /leaderboards/me: the signed-in player's overall, region and country rank. */
	.get(
		"/me",
		describe({
			description:
				"Ranks count the players with at least as much XP, as on the profile page. Region and country are null without a country on the profile.",
			response: standingResponse,
			summary: "The signed-in player's standing",
			tags: ["stats"],
		}),
		requireUser,
		rateLimit({ key: "stats.standing", max: 30, windowMs: 60_000 }),
		async (c) => {
			const body: PlayerStanding = await playerStanding(currentProfile(c));
			return c.json(body);
		}
	);

const statisticsRoutes = new Hono<AppEnv>()
	/** GET /statistics — latest pre-computed dashboard (statistics.php + api/statistics.html). */
	.get("/", async (c) => {
		const snapshot = await getStatisticsSnapshot();
		publicCache(c);
		// Day/hour bucket keys of the series are in this zone (legacy SGT).
		return c.json({ ...snapshot, timeZone: STATISTICS_TIME_ZONE });
	})
	/** GET /statistics/avatars?limit=120 — random avatars for the banner. */
	.get("/avatars", validate("query", limitQuery(120, 500)), async (c) => {
		const { limit } = c.req.valid("query");
		const avatars = await cached(
			`stats:avatars:${limit}`,
			60_000,
			() => randomAvatars(limit),
			BRIEF_STALE_MS
		);
		publicCache(c);
		return c.json({ avatars });
	})
	/** POST /statistics/refresh — regenerate the snapshot now (admin; legacy cron-key endpoint). */
	.post(
		"/refresh",
		describe({
			description:
				"Concurrent refreshes share one computation; replays of the same Idempotency-Key return the stored result.",
			summary: "Regenerate the statistics snapshot",
			tags: ["stats"],
		}),
		requireRole("admin"),
		rateLimit({ key: "stats.refresh", max: 3, windowMs: 60_000 }),
		idempotent(),
		async (c) => {
			const result = await refreshStatisticsOnce();
			await dropHeldStandings();
			clearCache("lb:");
			return c.json(result);
		}
	)
	/** GET /statistics/disconnects — mass-disconnect clusters of the last 24 h (research tab, mod+). */
	.get(
		"/disconnects",
		describe({ summary: "Mass-disconnect clusters (24 h)", tags: ["stats"] }),
		requireRole("mod"),
		async (c) => {
			const clusters = await disconnectClusters();
			return c.json({ available: true, clusters });
		}
	);

/** The live item counter is shared by every viewer for this long. */
const ITEM_COUNT_TTL_MS = 5000;

const itemCountView = z.object({
	at: z.string(),
	latestId: z.number().int(),
	total: z.number().int(),
});

export const statsRoutes = new Hono<AppEnv>()
	.route("/leaderboards", leaderboardRoutes)
	.route("/statistics", statisticsRoutes)
	/** GET /items is the live item counter, items in existence and the newest item number. */
	.get(
		"/items",
		describe({
			description:
				"Public. `total` counts every item copy that exists now (inventories, bank and Black Market listings); `latestId` is the number of the newest item ever created. Shared by all viewers and refreshed every few seconds.",
			response: itemCountView,
			summary: "Live item counter",
			tags: ["stats"],
		}),
		async (c) => {
			const count = await cached("stats:items", ITEM_COUNT_TTL_MS, () =>
				readItemCount()
			);
			cacheFor(c, 5, { staleWhileRevalidate: 30 });
			return c.json(count);
		}
	)
	/** GET /worldmap — players per country (all time / 24 h) + server markers (worldmap.php). */
	.get("/worldmap", async (c) => {
		const data = await cached(
			"stats:worldmap",
			TTL_MS,
			() => worldMap(),
			STALE_MS
		);
		publicCache(c);
		return c.json(data);
	});
