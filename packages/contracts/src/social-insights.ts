/**
 * Post insights and post activity (#790): what the author of an activity
 * post sees about who read it. Shared by the server (validation, OpenAPI) and
 * the web client (types).
 */
import { z } from "zod";

import { profileViewSourceSchema } from "./profile-insights";

const objectIdString = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");

/** Most posts one `POST /posts/views` call may count. */
export const POST_VIEWS_MAX = 50;

/** POST /api/social/posts/views: posts that were on the reader's screen. */
export const postViewsBodySchema = z.object({
	/** Where the posts were on screen (profile insights, #924). */
	from: profileViewSourceSchema.optional(),
	ids: z.array(objectIdString).min(1).max(POST_VIEWS_MAX),
});
export type PostViewsBody = z.infer<typeof postViewsBodySchema>;

/** POST /api/social/posts/views: how many of them counted as a new view. */
export const postViewsResponseSchema = z.object({ counted: z.number().int() });

/** Who the numbers cover: everyone, the author's followers, or the rest. */
export const INSIGHT_AUDIENCES = ["all", "followers", "others"] as const;
export type InsightAudience = (typeof INSIGHT_AUDIENCES)[number];

/** The span of "Views over time", counted from the moment of posting. */
export const INSIGHT_RANGES = ["since", "day", "week"] as const;
export type InsightRange = (typeof INSIGHT_RANGES)[number];

export const postInsightsQuerySchema = z.object({
	audience: z.enum(INSIGHT_AUDIENCES).default("all"),
	range: z.enum(INSIGHT_RANGES).default("since"),
});
export type PostInsightsQuery = z.infer<typeof postInsightsQuerySchema>;

/** One number with how it stands against the author's typical post. */
export const insightMetricSchema = z.object({
	/** null: fewer than 3 earlier posts to compare with. */
	compare: z.enum(["higher", "typical", "lower"]).nullable(),
	/** Median of the earlier posts at the same age; null as above. */
	typical: z.number().nullable(),
	value: z.number().int(),
});
export type InsightMetric = z.infer<typeof insightMetricSchema>;

/** A count so far at the end of each bucket, this item and the typical one. */
export const insightSeriesSchema = z.array(
	z.object({
		hour: z.number().int(),
		/** null: the post (or thread) isn't that old yet. */
		post: z.number().int().nullable(),
		typical: z.number().nullable(),
	})
);

/** GET /api/social/posts/:id/insights (the post's author only). */
export const postInsightsSchema = z.object({
	audience: z.enum(INSIGHT_AUDIENCES),
	/** Hours per point of `series`. */
	bucketHours: z.number().int(),
	metrics: z.object({
		follows: insightMetricSchema,
		profileVisits: insightMetricSchema,
		viewers: insightMetricSchema,
		views: insightMetricSchema,
	}),
	postedAt: z.string(),
	range: z.enum(INSIGHT_RANGES),
	/** Views so far at the end of each bucket, this post and the typical one. */
	series: insightSeriesSchema,
	/** How many earlier posts "Your typical post" is made of (up to 20). */
	typicalOf: z.number().int(),
});
export type PostInsights = z.infer<typeof postInsightsSchema>;

export const POST_ACTIVITY_SORTS = ["newest", "oldest"] as const;
export type PostActivitySort = (typeof POST_ACTIVITY_SORTS)[number];

export const postActivityQuerySchema = z.object({
	cursor: z.string().max(512).optional(),
	sort: z.enum(POST_ACTIVITY_SORTS).default("newest"),
});
export type PostActivityQuery = z.infer<typeof postActivityQuerySchema>;

/** GET /api/social/posts/:id/activity (the post's author only). */
export const postActivitySchema = z.object({
	items: z.array(
		z.object({
			at: z.string(),
			/** This player follows you. */
			followedBy: z.boolean(),
			/** You follow this player. */
			following: z.boolean(),
			id: z.string(),
			kind: z.enum(["like"]),
			/** Author summary of the player (see services/social/authors). */
			user: z.looseObject({
				avatar: z.string(),
				id: z.string(),
				name: z.string(),
				steamId: z.string(),
			}),
		})
	),
	likes: z.number().int(),
	nextCursor: z.string().nullable(),
	views: z.number().int(),
});
export type PostActivity = z.infer<typeof postActivitySchema>;
