// Request and response schemas of the leaderboard routes (../stats.ts). The
// response schemas document the wire shapes of @hype/contracts/stats and
// @hype/contracts/stats-regions for OpenAPI; the handlers are typed against
// those contract types.
import { flairLoadoutSchema } from "@hype/contracts/flair";
import {
	PLAYER_REGIONS,
	type PlayerRegion,
} from "@hype/contracts/player-regions";
import { z } from "zod";

import { isKnownCountryCode } from "../../services/stats/countries";
import { ACTIVITY_KEYS } from "../../services/stats/formulas";

const REGION_IDS = PLAYER_REGIONS.map((region) => region.id) as [
	PlayerRegion,
	...PlayerRegion[],
];

/* --------------------------------- request -------------------------------- */

const scopeFields = {
	country: z
		.string()
		.trim()
		.toUpperCase()
		.refine(isKnownCountryCode, "Unknown country code")
		.optional()
		.describe("ISO 3166-1 alpha-2 code: rank only this country's players"),
	region: z
		.enum(REGION_IDS)
		.optional()
		.describe("Player region id: rank only this region's players"),
};

const oneScope = (query: { country?: string; region?: string }) =>
	!(query.country && query.region);
const ONE_SCOPE = {
	message: "Pass region or country, not both",
	path: ["region"],
};

/** `?region=` or `?country=` (at most one; neither = the Global board). */
export const scopeQuery = z.object(scopeFields).refine(oneScope, ONE_SCOPE);

/** The overall board: `?limit=` plus the scope. */
export const overallQuery = z
	.object({
		limit: z.coerce.number().int().min(1).max(100).default(10),
		...scopeFields,
	})
	.refine(oneScope, ONE_SCOPE);

/* -------------------------------- response -------------------------------- */

/** A guild or faction tag chip next to a player's name. */
const tagChip = z.object({
	color: z.string(),
	name: z.string(),
	tag: z.string(),
});

const playerRef = z.object({
	avatar: z.string(),
	faction: tagChip
		.nullable()
		.optional()
		.describe(
			"The player's faction tag chip; null or absent when in no faction"
		),
	flair: flairLoadoutSchema.nullable().optional(),
	guild: tagChip
		.nullable()
		.optional()
		.describe("The player's guild tag chip; null or absent when in no guild"),
	name: z.string(),
	nameColor: z.string(),
	steamId: z.string(),
});

const numbers = <K extends string>(keys: readonly K[]) =>
	Object.fromEntries(keys.map((key) => [key, z.number()])) as Record<
		K,
		z.ZodNumber
	>;

const regionRef = z.object({ id: z.enum(REGION_IDS), name: z.string() });
const countryRef = z.object({ code: z.string(), name: z.string() });
const rankOf = z.object({ rank: z.number(), total: z.number() });
const topPlayer = z.object({ player: playerRef, score: z.number() });

const scope = z
	.discriminatedUnion("kind", [
		z.object({ kind: z.literal("global"), players: z.number() }),
		z.object({
			kind: z.literal("region"),
			players: z.number(),
			region: regionRef,
		}),
		z.object({
			country: countryRef,
			kind: z.literal("country"),
			players: z.number(),
			region: regionRef.nullable(),
		}),
	])
	.describe("Who the board ranks, with the number of players in it");

/** `{ items, rows, scope }` (`rows` is the deprecated alias of `items`). */
const board = <Row extends z.ZodType>(row: Row) =>
	z.object({ items: z.array(row), rows: z.array(row), scope });

const overallRow = z.object({
	...numbers([
		"assists",
		"battlepassKillingCamp",
		"battlepassTourOfDestruction",
		"credits",
		"deaths",
		"gems",
		"kdr",
		"kills",
		"level",
		"questsCompleted",
		"rank",
		"roundsWon",
		"score",
	]),
	country: z.object({ code: z.string().nullable(), name: z.string() }),
	globalRank: z
		.number()
		.nullable()
		.optional()
		.describe(
			"Region and country boards: the place on the Global board (null beyond 10,000)"
		),
	player: playerRef,
});

const activityRow = z.object({
	...numbers(ACTIVITY_KEYS),
	player: playerRef,
	rank: z.number(),
	score: z.number(),
});

const casinoRow = z.object({
	coinflipLosses: z.number().nullable(),
	coinflipWins: z.number().nullable(),
	jackpotWins: z.number().nullable(),
	lotteriesWon: z.number().nullable(),
	player: playerRef,
	rank: z.number(),
	safesOpened: z.number().nullable(),
});

const dodgeballRow = z.object({
	player: playerRef,
	rank: z.number(),
	s1: z.object({ skillRating: z.number(), topSpeed: z.number() }),
	s2: z.object({
		seasonHigh: z.number(),
		skillRating: z.number(),
		topSpeed: z.number(),
	}),
});

const countryRow = z.object({
	...numbers([
		"assists",
		"averageScore",
		"battlepassKillingCamp",
		"credits",
		"deaths",
		"gems",
		"kdr",
		"kills",
		"level",
		"players",
		"questsCompleted",
		"rank",
		"roundsWon",
		"score",
	]),
	code: z.string().nullable(),
	name: z.string(),
	region: z.enum(REGION_IDS).nullable(),
	topPlayer: topPlayer.nullable(),
});

const regionRow = z.object({
	...numbers(["averageScore", "countries", "players", "rank", "score"]),
	id: z.enum(REGION_IDS),
	name: z.string(),
	topPlayer: topPlayer.nullable(),
});

const bountyTargetRow = z.object({
	bounties: z.number().describe("Open bounties on the player"),
	lastPlacedAt: z.string().describe("ISO time of the newest open bounty"),
	player: playerRef,
	rank: z.number(),
	totalCents: z
		.number()
		.describe("Credits (cents) the player's killer collects"),
});

const bountyHunterRow = z.object({
	bounties: z.number().describe("Bounties collected"),
	collectedCents: z.number(),
	kills: z.number().describe("Kills that paid a bounty"),
	player: playerRef,
	rank: z.number(),
});

const bountyClaimRow = z.object({
	bounties: z.number(),
	cents: z.number(),
	claimedAt: z.string().describe("ISO time of the kill"),
	hunter: playerRef,
	target: playerRef,
});

export const bountiesResponse = z.object({
	hunters: z.array(bountyHunterRow),
	recent: z.array(bountyClaimRow),
	totals: z.object({
		...numbers([
			"claimedBounties",
			"claimedCents",
			"hunters",
			"openBounties",
			"openCents",
			"targets",
		]),
	}),
	wanted: z.array(bountyTargetRow),
});

export const overallResponse = board(overallRow);
export const casinoResponse = board(casinoRow);
export const dodgeballResponse = board(dodgeballRow);
export const activityResponse = board(activityRow).extend({
	available: z.boolean(),
});
export const countriesResponse = z.object({
	items: z.array(countryRow),
	rows: z.array(countryRow),
});
export const regionsResponse = z.object({ items: z.array(regionRow) });
export const standingResponse = z.object({
	country: countryRef.nullable(),
	ranking: z.object({
		country: rankOf.nullable(),
		overall: rankOf,
		region: rankOf.nullable(),
	}),
	region: regionRef.nullable(),
	score: z.number(),
	steamId: z.string(),
});
