// The Time played, Richest and Pets boards. Mounted on /api/stats/leaderboards by ../stats.ts.
import type { PetsLeaderboard } from "@hype/contracts/pets/boards";
import type {
	AroundYou,
	PlaytimeLeaderboard,
	PlaytimeRow,
	RichestLeaderboard,
} from "@hype/contracts/stats";
import { Hono } from "hono";

import {
	type AppEnv,
	currentProfile,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import {
	PETS_BOARD_CACHE_MS,
	readPetBoards,
} from "../../services/inventory/pets/leaderboard";
import { BRIEF_STALE_MS, cached } from "../../services/stats/cache";
import {
	PLAYTIME_CACHE_MS,
	playtimeAround,
	playtimeLeaderboard,
	playtimeRows,
} from "../../services/stats/playtime-leaderboard";
import {
	RICHEST_CACHE_MS,
	readRichest,
} from "../../services/stats/richest-leaderboard";
import {
	petsResponse,
	playtimeAroundResponse,
	playtimeQuery,
	playtimeResponse,
	richestResponse,
} from "./schemas";
import { publicCache, SCOPE_ERRORS, withNameTags } from "./shared";

/** Rows on the Time played board. */
const PLAYTIME_ROWS = 25;

/** Tag chips on the Time played rows that have a site profile. */
async function withPlaytimeTags(rows: PlaytimeRow[]): Promise<PlaytimeRow[]> {
	await withNameTags(
		rows.flatMap((row) => (row.player ? [{ player: row.player }] : []))
	);
	return rows;
}

export const timeAndWealthRoutes = new Hono<AppEnv>()
	/** GET /playtime?period=week|all: most time played on the game servers (top 25). */
	.get(
		"/playtime",
		describe({
			description:
				"Seconds connected to the game servers: this week (the last 7 UTC days including today) or all time. More time first, then the lower SteamID. Everyone is ranked (no region or country scope).",
			errors: SCOPE_ERRORS,
			response: playtimeResponse,
			summary: "Most time played (top 25)",
			tags: ["stats"],
		}),
		validate("query", playtimeQuery),
		async (c) => {
			const { period } = c.req.valid("query");
			const body: PlaytimeLeaderboard = await cached(
				`lb:playtime:${period}`,
				PLAYTIME_CACHE_MS,
				async () => ({
					items: await withPlaytimeTags(
						await playtimeLeaderboard(period, PLAYTIME_ROWS)
					),
					period,
				}),
				BRIEF_STALE_MS
			);
			publicCache(c);
			return c.json(body);
		}
	)
	/** GET /playtime/around?period=: the signed-in player's place on the Time played board. */
	.get(
		"/playtime/around",
		describe({
			description:
				"Up to 5 players above the signed-in player, their own row, then the players below: 10 rows, fewer at the top or bottom. Empty when they have not played in the period.",
			errors: SCOPE_ERRORS,
			response: playtimeAroundResponse,
			summary: "Players around you on the Time played board",
			tags: ["stats"],
		}),
		validate("query", playtimeQuery),
		requireUser,
		rateLimit({ key: "stats.playtime-around", max: 30, windowMs: 60_000 }),
		async (c) => {
			const { period } = c.req.valid("query");
			const { steamId } = currentProfile(c);
			const items = await cached(
				`lb:playtime-around:${period}:${steamId}`,
				PLAYTIME_CACHE_MS,
				async () =>
					withPlaytimeTags(
						await playtimeRows(await playtimeAround(period, steamId))
					)
			);
			const body: AroundYou<PlaytimeRow> = { items };
			return c.json(body);
		}
	)
	/** GET /richest: the 25 players with the highest net worth (in-game `!networth`). */
	.get(
		"/richest",
		describe({
			description:
				"Net worth is the in-game `!networth` figure: credits plus the store value of every item owned, in cents. Players with a private profile or a private inventory are left out. Worked out once an hour.",
			response: richestResponse,
			summary: "Richest players (top 25)",
			tags: ["stats"],
		}),
		async (c) => {
			const body: RichestLeaderboard = await cached(
				"lb:richest",
				RICHEST_CACHE_MS,
				async () => {
					// Worked out by the richest-board job (jobs/pkg-stats.ts).
					const board = await readRichest();
					await withNameTags(board.items);
					return board;
				}
			);
			publicCache(c);
			return c.json(body);
		}
	)
	/** GET /pets: the three pet boards (#2592). */
	.get(
		"/pets",
		describe({
			description:
				"The highest pet, the most species found and the rarest pet, one row a player on each board. Players with a private profile or a private inventory are left out, and so are pets inside a present. Worked out once an hour.",
			response: petsResponse,
			summary: "Pet boards (top 25 each)",
			tags: ["stats"],
		}),
		async (c) => {
			const body: PetsLeaderboard = await cached(
				"lb:pets",
				PETS_BOARD_CACHE_MS,
				async () => {
					// Worked out by the pets-board job (jobs/pkg-stats.ts).
					const boards = await readPetBoards();
					await withNameTags([
						...boards.level,
						...boards.rarest,
						...boards.species,
					]);
					return boards;
				}
			);
			publicCache(c);
			return c.json(body);
		}
	);
