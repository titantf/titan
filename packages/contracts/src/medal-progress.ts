// The family medals' progress (titantf/titan#769): what the medal collection
// (/inventory/medals) needs to show which contributor, donor, years, Smissmas,
// Secret Santa, challenge, contract and card set medals a player has, and how far they
// are from the next. GET /api/medals/progress, the signed-in player's own;
// GET /api/medals/players/:steamId, anyone's (playerMedalsSchema).
import { z } from "zod";

import { CLASS_TIERS } from "./contract-time";

export { yearsBetween } from "./medal-years";

export const medalProgressSchema = z.object({
	/** Smissmas advent doors opened, per calendar year, oldest first. */
	advent: z.array(
		z.object({ doors: z.number().int().min(0), year: z.number().int() })
	),
	/** Trading card sets crafted, per series with one or more. */
	cardSets: z.array(
		z.object({ crafted: z.number().int().min(0), series: z.number().int() })
	),
	/** Challenge sets with every challenge done. */
	challengeSets: z.number().int().min(0),
	/**
	 * GitHub work in titantf's public repos (the linked account's last sync): the
	 * commits, or the merged and landed pull requests when those are more.
	 */
	commits: z.number().int().min(0),
	/** Class contract ranks with at least one contract finished. */
	contractRanks: z.array(z.enum(CLASS_TIERS)),
	/**
	 * Everything given, in US cents: card payments (other currencies at the
	 * stored rate of the day) and items given to the trade bot.
	 */
	donatedCents: z.number().int().min(0),
	/**
	 * The ids of the medals they were given (medal-items.ts). A medal is never
	 * taken back, so these stay earned whatever the numbers say now (#5792).
	 */
	granted: z.array(z.string()).optional(),
	/**
	 * When they first joined Titan (ISO): their account here, or the Titan 2
	 * roster's join date when that is earlier.
	 */
	memberSince: z.string().nullable(),
	/** The first Secret Santa year of each step, or null. */
	santa: z.object({
		gave: z.number().int().nullable(),
		joined: z.number().int().nullable(),
		opened: z.number().int().nullable(),
	}),
});
export type MedalProgress = z.infer<typeof medalProgressSchema>;

/** The donor medals: the lifetime total (US cents) each one starts at. */
export const DONOR_MEDAL_CENTS = [
	500, 2500, 5000, 10_000, 25_000, 50_000,
] as const;

/**
 * The start of the donor medal a total reaches (0 below the first): all that
 * anyone but the player may see of what they gave.
 */
export function donorTierCents(cents: number): number {
	let tier = 0;
	for (const need of DONOR_MEDAL_CENTS) {
		if (cents >= need) {
			tier = need;
		}
	}
	return tier;
}

/**
 * GET /api/medals/players/:steamId: anyone's medals, for the Medals card on
 * every profile. `progress` is the family medals' progress with the donor
 * total cut to its tier (donorTierCents) and the join date to its day;
 * `flair` is the legacy medals they hold, as GET /api/flair/mine names it.
 */
export const playerMedalsSchema = z.object({
	flair: z.object({
		/** The year on a Titan 2 Legacy medal; null for any other or none. */
		badgeYear: z.number().int().nullable(),
		/** The flair ids of the legacy medals they hold. */
		owned: z.array(z.string()),
	}),
	progress: medalProgressSchema,
	/**
	 * The levels the player shows on their medals (#1678): of each medal whose
	 * item is set to "Show level", the level by medal id ("career-2-1").
	 * Absent when they show none.
	 */
	styleLevels: z.record(z.string(), z.number().int().min(1)).optional(),
});
export type PlayerMedals = z.infer<typeof playerMedalsSchema>;
