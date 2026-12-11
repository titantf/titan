/**
 * Player follows (one way, like X): request and response shapes of
 * `/api/social/follows`. Following someone puts their posts in your
 * Following feed; their profile says "Follows you" when they follow you.
 */
import { z } from "zod";

const isoDate = z.string();

/** Most players one player may follow. */
export const FOLLOW_MAX = 1000;

/** Rows per page of a Followers or Following list. */
export const FOLLOW_LIST_PAGE = 30;

export const followBodySchema = z.object({ following: z.boolean() });
export type FollowBody = z.infer<typeof followBodySchema>;

export const followStatusSchema = z.object({
	/** They follow you ("Follows you"). */
	followedBy: z.boolean(),
	/** You follow them. */
	following: z.boolean(),
	/** When both follows exist: the later of the two (friends since). */
	mutualSince: isoDate.nullable(),
	steamId: z.string(),
});
export type FollowStatus = z.infer<typeof followStatusSchema>;

export const followCountsSchema = z.object({
	followers: z.number().int().nonnegative(),
	following: z.number().int().nonnegative(),
	steamId: z.string(),
});
export type FollowCounts = z.infer<typeof followCountsSchema>;

/** The two lists of a profile: who follows them, and who they follow. */
export const FOLLOW_LIST_KINDS = ["followers", "following"] as const;
export type FollowListKind = (typeof FOLLOW_LIST_KINDS)[number];

/**
 * One row of a Followers or Following list, as the viewer sees it. `player`
 * is the site's player card (the same one posts carry); only the fields every
 * client needs are named.
 */
const followListEntrySchema = z.object({
	/** The viewer follows this player (false when signed out). */
	following: z.boolean(),
	/** This player follows the viewer (false when signed out). */
	followsYou: z.boolean(),
	player: z.looseObject({
		avatar: z.string(),
		level: z.number(),
		name: z.string(),
		steamId: z.string(),
	}),
	/** When this follow was made. */
	since: isoDate,
});

/** A list page as the API documents it. */
export const followListPageSchema = z.object({
	items: z.array(followListEntrySchema),
	nextCursor: z.string().nullable(),
});

/** A row with the player card the caller works with. */
export interface FollowListEntry<Player>
	extends Omit<z.infer<typeof followListEntrySchema>, "player"> {
	player: Player;
}

export interface FollowListPage<Player>
	extends Omit<z.infer<typeof followListPageSchema>, "items"> {
	items: FollowListEntry<Player>[];
}
