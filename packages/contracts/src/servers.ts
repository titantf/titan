// Shared response shapes of the servers package (/api/servers/*) used by the
// web and native clients. The server documents its routes with these schemas.
import { z } from "zod";

import {
	PING_URL_HINT,
	PING_URL_MAX_LENGTH,
	pingTarget,
} from "./servers-limits";

/** Today's daily raid (2X gems / EXP on servers running `gamemode`). */
export const dailyRaidSchema = z.object({
	gamemode: z.string(),
	/** Where the "Daily raid" link points: the raid post, or `/raids`. */
	href: z.string(),
	/** Social post announcing the raid (migrated raids only). */
	postId: z.string().nullable(),
});
export type DailyRaidInfo = z.infer<typeof dailyRaidSchema>;

/** GET /api/servers/costs — donations this month vs the monthly server-cost goal. */
export const serverCostsSchema = z.object({
	/** False when donations could not be read (the bar shows the minimum). */
	available: z.boolean(),
	/** Currency of `goal` and `raised` (ISO 4217, e.g. "SGD"). */
	currency: z.string(),
	/**
	 * Monthly goal in major units of `currency`.
	 * @deprecated use `goalCents` (money on the wire is integer minor units); kept until 2027-01-31.
	 */
	goal: z.number(),
	/** Monthly goal in minor units (cents) of `currency`. */
	goalCents: z.number().int(),
	/** Donations this month in other currencies (not counted towards the goal). */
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
	 * Donations this month in `currency`, major units.
	 * @deprecated use `raisedCents` (kept until 2027-01-31).
	 */
	raised: z.number(),
	/** Donations this month in minor units (cents) of `currency`. */
	raisedCents: z.number().int(),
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
	pingTarget,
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
