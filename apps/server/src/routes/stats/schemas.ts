// Request and response schemas of the leaderboard routes (../stats.ts). The
// response schemas document the wire shapes of @hype/contracts/stats and
// @hype/contracts/stats-regions for OpenAPI; the handlers are typed against
// those contract types.
import { headLookSchema } from "@hype/contracts/bounty-head";
import { PET_RARITIES } from "@hype/contracts/pets/genes";
import { playerRefSchema } from "@hype/contracts/player-ref";
import {
	PLAYER_REGIONS,
	type PlayerRegion,
} from "@hype/contracts/player-regions";
import { unusualEffectSchema } from "@hype/contracts/unusual-schemas";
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

/** The Time played board's `?period=` (this week by default). */
export const PLAYTIME_PERIODS = ["week", "all"] as const;

/** `?period=week|all` of the Time played board. */
export const playtimeQuery = z.object({
	period: z
		.enum(PLAYTIME_PERIODS)
		.default("week")
		.describe("week: the last 7 UTC days including today; all: all time"),
});

/* -------------------------------- response -------------------------------- */

const numbers = <K extends string>(keys: readonly K[]) =>
	Object.fromEntries(keys.map((key) => [key, z.number()])) as Record<
		K,
		z.ZodNumber
	>;

const regionRef = z.object({ id: z.enum(REGION_IDS), name: z.string() });
const countryRef = z.object({ code: z.string(), name: z.string() });
const rankOf = z.object({ rank: z.number(), total: z.number() });
const topPlayer = z.object({ player: playerRefSchema, score: z.number() });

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
		"contractsCompleted",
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
	player: playerRefSchema,
	rebirths: z
		.number()
		.int()
		.min(1)
		.optional()
		.describe(
			"Rebirths so far (absent without one); `level` counts since the last"
		),
});

const activityRow = z.object({
	...numbers(ACTIVITY_KEYS),
	player: playerRefSchema,
	rank: z.number(),
	score: z.number(),
});

const casinoRow = z.object({
	coinflipLosses: z.number().nullable(),
	coinflipWins: z.number().nullable(),
	jackpotWins: z.number().nullable(),
	lotteriesWon: z.number().nullable(),
	player: playerRefSchema,
	rank: z.number(),
	safesOpened: z.number().nullable(),
	wins: z.number(),
});

const dodgeballRow = z.object({
	player: playerRefSchema,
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
		"contractsCompleted",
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
	look: headLookSchema
		.nullable()
		.describe(
			"The player's head as they last looked on a server; null when no server has seen them"
		),
	player: playerRefSchema,
	rank: z.number(),
	totalCents: z
		.number()
		.describe("Credits (cents) the player's killer collects"),
});

const bountyHunterRow = z.object({
	bounties: z.number().describe("Bounties collected"),
	collectedCents: z.number(),
	heads: z.number().describe("Heads taken"),
	kills: z.number().describe("Kills that paid a bounty"),
	player: playerRefSchema,
	rank: z.number(),
});

const bountyClaimRow = z.object({
	bounties: z.number(),
	cents: z.number(),
	claimedAt: z.string().describe("ISO time of the kill"),
	head: headLookSchema
		.nullable()
		.describe("The head the hunter took; null for a claim without one"),
	hunter: playerRefSchema,
	target: playerRefSchema,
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

/** `{ items }`: the signed-in player's window of a board (up to 5 above, them, the rest below). */
export const overallAroundResponse = z.object({ items: z.array(overallRow) });

const playtimeRow = z.object({
	player: playerRefSchema
		.nullable()
		.describe("null for a SteamID with no site profile (a legacy row)"),
	rank: z.number(),
	seconds: z.number().describe("Seconds on the game servers in the period"),
	steamId: z.string(),
});

export const playtimeResponse = z.object({
	items: z.array(playtimeRow),
	period: z.enum(PLAYTIME_PERIODS),
});
export const playtimeAroundResponse = z.object({
	items: z.array(playtimeRow),
});

const richestRow = z.object({
	creditsCents: z.number(),
	itemsCents: z.number().describe("Store value of the items owned"),
	player: playerRefSchema,
	rank: z.number(),
	totalCents: z.number().describe("Net worth: credits plus items"),
});

export const richestResponse = z.object({
	computedAt: z.string().describe("ISO time the board was worked out"),
	items: z.array(richestRow),
});

const petBoardPet = z.object({
	name: z.string().describe('Name its owner gave it; "" without one'),
	rarity: z.enum(PET_RARITIES),
	speciesName: z.string(),
	unusual: unusualEffectSchema.nullable(),
});

export const petsResponse = z.object({
	computedAt: z.string().describe("ISO time the boards were worked out"),
	level: z.array(
		z.object({
			level: z.number(),
			pet: petBoardPet,
			player: playerRefSchema,
			rank: z.number(),
			xp: z.number(),
		})
	),
	rarest: z.array(
		z.object({
			oneIn: z
				.number()
				.describe("One in this many shop eggs gives this rarity and effect"),
			pet: petBoardPet,
			player: playerRefSchema,
			rank: z.number(),
		})
	),
	species: z.array(
		z.object({
			found: z.number().describe("Species found, sold ones included"),
			player: playerRefSchema,
			rank: z.number(),
		})
	),
	speciesTotal: z.number(),
});
