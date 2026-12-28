/**
 * Blocking other players (#216): request and response shapes of
 * `/api/social/blocks`. A block hides the blocked player's posts, comments,
 * replies and chat lines from the blocker, and stops them following,
 * replying to, mentioning, gifting or sending trade offers to the blocker.
 * Blocking also removes the follows between the two, both ways.
 */
import { z } from "zod";

const isoDate = z.string();

/** Most players one player may block. */
export const BLOCK_MAX = 1000;

/** Rows per page of the block list in settings. */
export const BLOCK_LIST_PAGE = 30;

export const blockBodySchema = z.object({ blocked: z.boolean() });
export type BlockBody = z.infer<typeof blockBodySchema>;

export const blockStatusSchema = z.object({
	/** You blocked them. */
	blocked: z.boolean(),
	steamId: z.string(),
});
export type BlockStatus = z.infer<typeof blockStatusSchema>;

/** One row of the viewer's block list, newest block first. */
const blockListEntrySchema = z.object({
	player: z.looseObject({
		avatar: z.string(),
		level: z.number(),
		name: z.string(),
		steamId: z.string(),
	}),
	/** When the block was made. */
	since: isoDate,
});

export const blockListPageSchema = z.object({
	items: z.array(blockListEntrySchema),
	nextCursor: z.string().nullable(),
});

/** A row with the player card the caller works with. */
export interface BlockListEntry<Player>
	extends Omit<z.infer<typeof blockListEntrySchema>, "player"> {
	player: Player;
}

export interface BlockListPage<Player> {
	items: BlockListEntry<Player>[];
	nextCursor: string | null;
}

/** A refused interaction, when the block is your own (#4422). */
export const BLOCKING_TEXT = "You blocked this player. Unblock them first.";

/** A refused interaction, when the other player blocked you. */
export const BLOCKED_TEXT = "You can't do that: this player has blocked you.";
