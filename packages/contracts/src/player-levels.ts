/**
 * GET /api/social/profiles/:steamId/levels: every level a player has, in one
 * small read for the account menu and the profile header. Shared by the
 * server (OpenAPI response) and the web client (type).
 */
import { z } from "zod";

/** A collector level (items or trading cards). */
export const collectorLevelSchema = z.object({
	/** Everything collected: every section or series finished. */
	complete: z.boolean(),
	level: z.number().int().min(1),
	/** One per item or card in each set it is in, a bonus per finished set. */
	points: z.number().int().min(0).optional(),
	/** Sections (items) or series (cards) there are to finish. */
	sets: z.number().int().min(0).optional(),
	/** Sections or series finished. */
	setsDone: z.number().int().min(0).optional(),
	/** Different items or cards owned. */
	unique: z.number().int().min(0).optional(),
});

/**
 * `null` means the player has none: no season XP in the running season,
 * nothing collected, no running battle pass. A private profile answers with
 * every level but the career one null, except to its owner and staff; the card
 * collector is also null to others when the inventory is private.
 */
export const playerLevelsResponseSchema = z.object({
	/** Best level in a battle pass that is running now. */
	battlepass: z.number().int().min(1).nullable(),
	/** Trading-card collector level (cards owned in the inventory). */
	cards: collectorLevelSchema.nullable(),
	/**
	 * Career level since the last rebirth, as every name shows it (always
	 * public, like the author chips).
	 */
	career: z.number().int().min(1),
	/** Career level of all XP ever earned. Only after a rebirth (#675). */
	careerLifetime: z.number().int().min(1).optional(),
	/** Item collector level (the collection book). */
	items: collectorLevelSchema.nullable(),
	/**
	 * Season XP in a season before the running one (#1323). Absent without
	 * one: the season level then only repeats the career level and the chips
	 * leave it out (`seasonLevelShown`, season-level.ts).
	 */
	pastSeason: z.boolean().optional(),
	/** Rebirths so far, for the badge window (#1916). Absent without one. */
	rebirths: z.number().int().min(1).optional(),
	/** Level in the running season. */
	season: z.number().int().nullable(),
	/**
	 * The player's place on the running season's board (1 is first, ties
	 * share it) and that season's number (#808). Null without season XP, so
	 * an unranked player shows no season rank.
	 */
	seasonRank: z
		.object({
			place: z.number().int().min(1),
			season: z.number().int().min(1),
		})
		.nullable()
		.optional(),
});

export type PlayerLevelsResponse = z.infer<typeof playerLevelsResponseSchema>;
