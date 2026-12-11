// Work package: progression, seasons (1-month UTC calendar seasons, season XP,
// season leaderboards, past seasons' frozen standings, season badges).
// Mounted at /api/progression/seasons. Every read is public except /me; the
// card of a private profile (/players/:steamId) is only for its owner and
// staff, like the profile itself.
import type {
	MySeasonResponse,
	PlayerSeasonsResponse,
	SeasonCountriesResponse,
	SeasonLeaderboardResponse,
	SeasonsResponse,
} from "@hype/contracts/progression";
import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import {
	cacheFor,
	currentUser,
	HttpError,
	requireUser,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import {
	mySeason,
	playerSeasonsFor,
	seasonCountries,
	seasonLeaderboard,
	seasonsOverview,
} from "../../services/progression/seasons/leaderboard";
import { toSeasonDto } from "../../services/progression/seasons/seasons";
import { viewerOf } from "../social/context";

const TAGS = ["progression"];

/** Browser/CDN cache of public season reads: 60 s fresh, 5 min stale-while-revalidate. */
const publicCache = (c: Context<AppEnv>) =>
	cacheFor(c, 60, { staleWhileRevalidate: 300 });

const seasonNotFound = () =>
	new HttpError(404, "SEASON_NOT_FOUND", "No such season");

const SEASON_NUMBER = z.coerce.number().int().min(1).max(100_000);
const numberParam = z.object({ number: SEASON_NUMBER });
const countryQuery = z.object({
	/** ISO2 code (the code the country leaderboard uses). */
	country: z
		.string()
		.regex(/^[A-Za-z]{2}$/u, "ISO 3166 alpha-2 code")
		.transform((v) => v.toUpperCase())
		.optional(),
});

/* ------------------------- response schemas (docs) ------------------------ */

const seasonSchema = z.object({
	endsAt: z.string(),
	frozenAt: z.string().nullable(),
	name: z.string(),
	number: z.number().int(),
	players: z.number().int(),
	startsAt: z.string(),
	status: z.enum(["active", "frozen"]),
});
const countrySchema = z.object({ code: z.string(), name: z.string() });
const standingSchema = z.object({
	country: countrySchema.nullable(),
	countryRank: z.number().int().nullable(),
	frozen: z.boolean(),
	level: z.number().int(),
	progress: z.number(),
	rank: z.number().int(),
	season: z.number().int(),
	xp: z.number().int(),
	xpForNextLevel: z.number().int(),
	xpIntoLevel: z.number().int(),
});
const badgeSchema = z.object({
	awardedAt: z.string(),
	kind: z.string(),
	label: z.string(),
	season: z.number().int(),
});
const seasonsResponseSchema = z.object({
	current: seasonSchema.nullable(),
	items: z.array(seasonSchema),
});
const leaderboardResponseSchema = z.object({
	country: countrySchema.nullable(),
	frozen: z.boolean(),
	items: z.array(
		z.object({
			country: countrySchema.nullable(),
			level: z.number().int(),
			player: z.object({
				avatar: z.string(),
				name: z.string(),
				nameColor: z.string(),
				steamId: z.string(),
			}),
			rank: z.number().int(),
			xp: z.number().int(),
		})
	),
	season: seasonSchema,
});
const countriesResponseSchema = z.object({
	items: z.array(countrySchema.extend({ players: z.number().int() })),
});
const myResponseSchema = z.object({
	season: seasonSchema.nullable(),
	standing: standingSchema.nullable(),
});
const playerResponseSchema = z.object({
	badges: z.array(badgeSchema),
	current: z
		.object({ season: seasonSchema, standing: standingSchema.nullable() })
		.nullable(),
	history: z.array(standingSchema),
});

export const seasonsRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			response: seasonsResponseSchema,
			summary: "Seasons, newest first, and the current one",
			tags: TAGS,
		}),
		async (c) => {
			const body: SeasonsResponse = await seasonsOverview();
			publicCache(c);
			return c.json(body);
		}
	)
	.get(
		"/me",
		describe({
			errors: [{ code: "SEASON_NOT_FOUND", status: 404 }],
			response: myResponseSchema,
			summary: "My season XP, level and rank (also outside the top 100)",
			tags: TAGS,
		}),
		requireUser,
		validate("query", z.object({ season: SEASON_NUMBER.optional() })),
		async (c) => {
			const { season: number } = c.req.valid("query");
			const { season, standing } = await mySeason(currentUser(c).id, number);
			if (number !== undefined && !season) {
				throw seasonNotFound();
			}
			const body: MySeasonResponse = {
				season: season ? toSeasonDto(season) : null,
				standing,
			};
			return c.json(body);
		}
	)
	.get(
		"/players/:steamId",
		describe({
			response: playerResponseSchema,
			summary:
				"A player's current season level, past standings and badges (empty for a private profile, except for its owner and staff)",
			tags: TAGS,
		}),
		validate(
			"param",
			z.object({ steamId: z.string().regex(/^\d{17}$/u, "SteamID64") })
		),
		async (c) => {
			const res = await playerSeasonsFor(
				c.req.valid("param").steamId,
				viewerOf(c)
			);
			// A private profile's answer depends on the viewer: it keeps the API's
			// default `private, no-store`.
			if (res.shared) {
				publicCache(c);
			}
			const body: PlayerSeasonsResponse = res.body;
			return c.json(body);
		}
	)
	.get(
		"/:number/leaderboard",
		describe({
			errors: [{ code: "SEASON_NOT_FOUND", status: 404 }],
			response: leaderboardResponseSchema,
			summary:
				"Top 100 of a season by season XP (live, or the frozen final standings), globally or in one country",
			tags: TAGS,
		}),
		validate("param", numberParam),
		validate("query", countryQuery),
		async (c) => {
			const { number } = c.req.valid("param");
			const { country } = c.req.valid("query");
			const body: SeasonLeaderboardResponse | null = await seasonLeaderboard(
				number,
				country ?? null
			);
			if (!body) {
				throw seasonNotFound();
			}
			publicCache(c);
			return c.json(body);
		}
	)
	.get(
		"/:number/countries",
		describe({
			errors: [{ code: "SEASON_NOT_FOUND", status: 404 }],
			response: countriesResponseSchema,
			summary: "Countries with players in a season, most players first",
			tags: TAGS,
		}),
		validate("param", numberParam),
		async (c) => {
			const body: SeasonCountriesResponse | null = await seasonCountries(
				c.req.valid("param").number
			);
			if (!body) {
				throw seasonNotFound();
			}
			publicCache(c);
			return c.json(body);
		}
	);
