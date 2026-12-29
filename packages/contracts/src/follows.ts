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

export const followBodySchema = z.object({
	following: z.boolean(),
	/**
	 * The bell (#5094): tell me about their new posts. Left out, it stays as it
	 * is; an unfollow always turns it off.
	 */
	notifyPosts: z.boolean().optional(),
	/** The post the follow was made from: counts in its insights (#790). */
	viaPostId: z
		.string()
		.regex(/^[a-f\d]{24}$/i, "Invalid id")
		.optional(),
});
export type FollowBody = z.infer<typeof followBodySchema>;

export const followStatusSchema = z.object({
	/** They follow you ("Follows you"). */
	followedBy: z.boolean(),
	/** You follow them. */
	following: z.boolean(),
	/** When both follows exist: the later of the two (friends since). */
	mutualSince: isoDate.nullable(),
	/** You are told about their new posts (#5094). */
	notifyPosts: z.boolean(),
	steamId: z.string(),
});
export type FollowStatus = z.infer<typeof followStatusSchema>;

export const followCountsSchema = z.object({
	followers: z.number().int().nonnegative(),
	following: z.number().int().nonnegative(),
	/** Players who follow each other (#149); null when the viewer may not see them. */
	friends: z.number().int().nonnegative().nullable(),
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
export const followListEntrySchema = z.object({
	/** The viewer follows this player (false when signed out). */
	following: z.boolean(),
	/** This player follows the viewer (false when signed out). */
	followsYou: z.boolean(),
	player: z.looseObject({
		avatar: z.string(),
		level: z.number(),
		name: z.string(),
		/** Rebirths so far, for the badge window (#1916). */
		rebirths: z.number().int().min(1).optional(),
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

/** Rows per page of a post's Likes list (#800). */
export const POST_LIKES_PAGE = 30;

/**
 * One page of a post's Likes list (#800): the players the viewer follows come
 * first (all of them, on the first page), then everyone else, newest like
 * first in each. A row's `following` says which group it is in.
 */
export const postLikesPageSchema = z.object({
	items: z.array(
		followListEntrySchema.omit({ since: true }).extend({
			/** When this player liked the post. */
			likedAt: isoDate,
		})
	),
	nextCursor: z.string().nullable(),
});

export interface PostLikeEntry<Player>
	extends Omit<FollowListEntry<Player>, "since"> {
	likedAt: string;
}

export interface PostLikesPage<Player> {
	items: PostLikeEntry<Player>[];
	nextCursor: string | null;
}
