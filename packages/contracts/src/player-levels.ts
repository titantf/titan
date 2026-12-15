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
	/** Career level from total XP (always public, like the author chips). */
	career: z.number().int().min(1),
	/** Item collector level (the collection book). */
	items: collectorLevelSchema.nullable(),
	/** Level in the running season. */
	season: z.number().int().nullable(),
});

export type PlayerLevelsResponse = z.infer<typeof playerLevelsResponseSchema>;
