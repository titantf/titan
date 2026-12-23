/**
 * Bounty heads (#52): the player whose kill collects a bounty keeps the
 * victim's head as an item. The store item is one definition; what makes a
 * head the head of somebody (their class, team, worn cosmetics, name, the
 * bounty, when and where) is on the copy itself, and the site draws it in 3D.
 * A head is a trophy: it never leaves the player who took it.
 */
import { z } from "zod";

import { WORN_CLASSES, wornItemSchema } from "./worn-look";

/** What the 3D head is drawn from. */
export const headLookSchema = z.object({
	class: z.enum(WORN_CLASSES),
	/** Empty when the victim keeps their look to themselves: the bare class head. */
	items: z.array(wornItemSchema),
	team: z.enum(["red", "blu"]),
});
export type HeadLook = z.infer<typeof headLookSchema>;

export const bountyHeadSchema = headLookSchema.extend({
	/** Every bounty the kill collected, in credits (cents). */
	amountCents: z.number().int(),
	claimedAt: z.string(),
	/** The game server of the kill; null when it is not known any more. */
	server: z.object({ id: z.string(), name: z.string() }).nullable(),
	victim: z.object({ name: z.string(), steamId: z.string() }),
});
export type BountyHead = z.infer<typeof bountyHeadSchema>;

/** One head on a player's trophy shelf. */
export const trophyHeadSchema = z.object({
	head: bountyHeadSchema,
	/** The inventory copy. */
	id: z.string(),
	/** Its page, `/item/<serial>`. */
	serial: z.number().int().nullable(),
});
export type TrophyHead = z.infer<typeof trophyHeadSchema>;

/** `GET /api/bounty-heads/players/:steamId`. */
export const trophyShelfSchema = z.object({
	/** Newest first, the latest TROPHY_SHELF_LIMIT. */
	heads: z.array(trophyHeadSchema),
	total: z.number().int(),
});
export type TrophyShelf = z.infer<typeof trophyShelfSchema>;
