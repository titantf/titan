// Shared response shapes of the servers package (/api/servers/*) used by the
// web and native clients. The server documents its routes with these schemas.
import { z } from "zod";

import {
	REFERRAL_CLAIM_DAYS_HINT,
	REFERRAL_CLAIM_DAYS_MAX,
} from "./referral-claim";
import {
	PING_URL_HINT,
	PING_URL_MAX_LENGTH,
	PLAYER_ALERT_HINT,
	PLAYER_ALERT_MAX,
	pingTarget,
} from "./servers-limits";
import { WEEKLY_DROPS_HINT, WEEKLY_DROPS_MAX } from "./weekly-drops";

/** Today's daily raid (2X gems / EXP on servers running `gamemode`). */
export const dailyRaidSchema = z.object({
	gamemode: z.string(),
	/** Where the "Daily raid" link points: the raid post, or `/raids`. */
	href: z.string(),
	/** Social post announcing the raid (migrated raids only). */
	postId: z.string().nullable(),
});
export type DailyRaidInfo = z.infer<typeof dailyRaidSchema>;

/** One game server's share of this month's real cost (titantf/titan#954). */
export const serverCostLineSchema = z.object({
	/** USD cents billed this month for the machine(s) running this server. */
	cents: z.number().int(),
	/** ISO 3166-1 alpha-2 country of the server, "" when unknown. */
	countryId: z.string(),
	/** Game server id (links to /servers/:id). */
	id: z.string(),
	/** Public name: the alias, else the live hostname. Never an address. */
	name: z.string(),
});
export type ServerCostLine = z.infer<typeof serverCostLineSchema>;

export const RAISED_SOURCE_KEYS = [
	"plus",
	"shop",
	"donations",
	"sponsors",
] as const;

/**
 * GET /api/servers/now: how many people are around, for the Play button
 * (titantf/titan#1560). `online` is on the website or on a game server, each
 * person once. `playing` is on a game server, bots left out; null when the
 * servers' state is unknown.
 */
export const serversNowSchema = z.object({
	online: z.number().int().nonnegative(),
	playing: z.number().int().nonnegative().nullable(),
});

export type ServersNow = z.infer<typeof serversNowSchema>;

/**
 * GET /api/servers/costs — supporter money this month vs what the game
 * servers cost a month (Azure list prices, titantf/titan#954).
 * Every amount is in US dollars.
 */
export const serverCostsSchema = z.object({
	/**
	 * False while the real monthly server cost is not known (the cost feed ran
	 * neither this month nor last month): goal, percent and width are then 0
	 * and clients hide the card. Never a hand-typed goal.
	 */
	available: z.boolean(),
	/** Supporter money this month by where it came from, USD cents. */
	bySource: z.array(
		z.object({ cents: z.number().int(), source: z.enum(RAISED_SOURCE_KEYS) })
	),
	/** Cost of the game servers so far this month (monthly cost pro rata), USD cents. */
	costCents: z.number().int(),
	/** Always "USD". */
	currency: z.string(),
	/** Monthly cost of the game servers (Azure list prices), USD cents. */
	forecastCents: z.number().int(),
	/**
	 * The goal in major units, 0 when unknown.
	 * @deprecated use `goalCents` (money on the wire is integer minor units); kept until 2027-01-31.
	 */
	goal: z.number(),
	/** The goal: the expected cost for the whole month, USD cents. */
	goalCents: z.number().int(),
	/** The month the figures are for, "YYYY-MM" (UTC). */
	month: z.string(),
	/**
	 * Money this month in a currency with no stored exchange rate yet, not
	 * counted in `raisedCents`.
	 */
	otherCurrencies: z.array(
		z.object({
			/** @deprecated major units; use `amountCents` (kept until 2027-01-31). */
			amount: z.number(),
			amountCents: z.number().int(),
			currency: z.string(),
		})
	),
	percent: z.number(),
	/**
	 * Raised this month, USD major units.
	 * @deprecated use `raisedCents` (kept until 2027-01-31).
	 */
	raised: z.number(),
	/** All supporter money this month (Titan+, shop and gems, donations, sponsored servers), USD cents. */
	raisedCents: z.number().int(),
	/** Cost this month per game server, highest first. */
	servers: z.array(serverCostLineSchema),
	/** Cost not tied to one game server (shared network, storage...), USD cents. */
	sharedCents: z.number().int(),
	/** When the prices were last read from Azure (ISO), null before the first read. */
	updatedAt: z.string().nullable(),
	/** Bar width in percent: clamp(percent, 5, 100) like the legacy bar. */
	width: z.number(),
});
export type ServerCostsResponse = z.infer<typeof serverCostsSchema>;

/** GET /api/servers/stats and the `stats` block of GET /api/servers/:id. */
export const serverStatsSchema = z.object({
	/** Daily peak of human players (bots excluded), oldest first. */
	allTime: z.array(z.object({ day: z.string(), players: z.number() })),
	/** Every sample of the last 24 hours, oldest first. */
	last24h: z.array(z.object({ date: z.string(), players: z.number() })),
});
export type ServerStatsResponse = z.infer<typeof serverStatsSchema>;

/* -------------------------------- ping points ------------------------------- */

// The ping point rules and the seeding target live in ./servers-limits
// (zod-free, for client bundles); re-exported here next to the schema.
export {
	PING_HOST_SUFFIX,
	PING_URL_HINT,
	PING_URL_MAX_LENGTH,
	PLAYER_ALERT_HINT,
	PLAYER_ALERT_MAX,
	pingTarget,
	playerAlertNumber,
	seedingTarget,
} from "./servers-limits";

/**
 * Admin input for a game server's ping point: empty (no ping shown) or an
 * address `pingTarget` accepts, saved in its normal form.
 */
export const pingUrlSchema = z
	.string()
	.trim()
	.max(PING_URL_MAX_LENGTH)
	.refine((v) => v === "" || pingTarget(v) !== null, {
		message: PING_URL_HINT,
	})
	.transform((v) => (v === "" ? "" : (pingTarget(v) ?? "")));

/** Staff are told when a server has more players than this (#409); 0 = never. */
export const playerAlertAboveSchema = z
	.number(PLAYER_ALERT_HINT)
	.int(PLAYER_ALERT_HINT)
	.min(0, PLAYER_ALERT_HINT)
	.max(PLAYER_ALERT_MAX, PLAYER_ALERT_HINT);

/** Days a new player can say who invited them (#2090). */
export const referralClaimDaysSchema = z
	.number(REFERRAL_CLAIM_DAYS_HINT)
	.int(REFERRAL_CLAIM_DAYS_HINT)
	.min(1, REFERRAL_CLAIM_DAYS_HINT)
	.max(REFERRAL_CLAIM_DAYS_MAX, REFERRAL_CLAIM_DAYS_HINT);

/** Item drops a week a player who plays gets for sure (#157); 0 = off. */
export const weeklyDropsGoalSchema = z
	.number(WEEKLY_DROPS_HINT)
	.int(WEEKLY_DROPS_HINT)
	.min(0, WEEKLY_DROPS_HINT)
	.max(WEEKLY_DROPS_MAX, WEEKLY_DROPS_HINT);
