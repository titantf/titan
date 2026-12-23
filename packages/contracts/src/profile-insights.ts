/**
 * Profile insights (#924): the numbers of a player's own Insights page
 * (views, viewers, followers and every post). Shared by the server
 * (validation, OpenAPI) and the web client (types).
 */
import { z } from "zod";

/** First day post views were counted (#790). */
export const POST_VIEWS_SINCE = "2026-12-18";
/**
 * First day profile views, countries, sources, link clicks, shares and
 * unfollows were counted. Nothing of these exists from before it.
 */
export const PROFILE_VIEWS_SINCE = "2026-12-23";

/** Where a view of a post or a profile came from. */
export const PROFILE_VIEW_SOURCES = [
	"feed",
	"profile",
	"search",
	"guild",
	"discord",
	"launcher",
	"game",
	"outside",
	"other",
] as const;
export type ProfileViewSource = (typeof PROFILE_VIEW_SOURCES)[number];
export const profileViewSourceSchema = z.enum(PROFILE_VIEW_SOURCES);

const steamIdString = z.string().regex(/^\d{17}$/, "Invalid Steam ID");
const objectIdString = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");

export const profileSteamIdParamSchema = z.object({ steamId: steamIdString });

/** POST /api/social/insights/profiles/:steamId/view */
export const profileViewBodySchema = z.object({
	from: profileViewSourceSchema.default("other"),
});

/** Links of a profile with a name of their own; others are the bio's. */
export const PROFILE_LINK_KEYS = ["steam", "github", "custom"] as const;

/** POST /api/social/insights/profiles/:steamId/link */
export const profileLinkBodySchema = z.object({
	/** One of PROFILE_LINK_KEYS, or the address of a link in the bio. */
	link: z.string().trim().min(1).max(300),
});

export const countedResponseSchema = z.object({ counted: z.number().int() });

export const PROFILE_INSIGHT_RANGES = ["7d", "30d", "90d", "all"] as const;
export type ProfileInsightRange = (typeof PROFILE_INSIGHT_RANGES)[number];
export const PROFILE_INSIGHT_DAYS: Record<
	Exclude<ProfileInsightRange, "all">,
	number
> = { "7d": 7, "30d": 30, "90d": 90 };

/** GET /api/social/insights */
export const profileInsightsQuerySchema = z.object({
	/** Staff only: the SteamID64 of another player. */
	player: steamIdString.optional(),
	range: z.enum(PROFILE_INSIGHT_RANGES).default("30d"),
});
export type ProfileInsightsQuery = z.infer<typeof profileInsightsQuerySchema>;

const count = z.number().int();

/** One UTC day. Days with nothing at all are left out. */
export const profileInsightDaySchema = z.object({
	comments: count,
	day: z.string(),
	followerViewers: count,
	follows: count,
	likes: count,
	postViews: count,
	profileViews: count,
	quotes: count,
	reposts: count,
	shares: count,
	unfollows: count,
	/** People who saw a post or the profile, each once a day. */
	viewers: count,
});
export type ProfileInsightDayRow = z.infer<typeof profileInsightDaySchema>;

/** A total, and the same total of the days before; null: not all counted. */
const totalSchema = z.object({ previous: count.nullable(), value: count });
export type InsightTotal = z.infer<typeof totalSchema>;

const countryCounts = z.array(z.object({ code: z.string(), n: count }));

export const profileInsightsSchema = z.object({
	days: z.array(profileInsightDaySchema),
	followers: z.object({
		/** Countries of the newest `countriesOf` followers, from their profiles. */
		countries: countryCounts,
		countriesOf: count,
		total: count,
	}),
	/** First and last UTC day of the range. */
	from: z.string(),
	/** Clicks per link: a PROFILE_LINK_KEYS name or a bio link's address. */
	links: z.array(z.object({ link: z.string(), n: count })),
	player: z.object({ name: z.string(), steamId: z.string() }),
	range: z.enum(PROFILE_INSIGHT_RANGES),
	to: z.string(),
	totals: z.object({
		interactions: totalSchema,
		netFollowers: totalSchema,
		viewers: totalSchema,
		views: totalSchema,
	}),
	viewers: z.object({
		countries: countryCounts,
		followers: count,
		/** Views in each UTC hour, 0 to 23. */
		hours: z.array(count).length(24),
		others: count,
		sources: z.array(z.object({ n: count, source: profileViewSourceSchema })),
	}),
});
export type ProfileInsights = z.infer<typeof profileInsightsSchema>;

export const INSIGHT_POST_KINDS = ["posts", "replies"] as const;
export type InsightPostKind = (typeof INSIGHT_POST_KINDS)[number];
export const INSIGHT_POST_SORTS = ["latest", "views"] as const;
export type InsightPostSort = (typeof INSIGHT_POST_SORTS)[number];

/** GET /api/social/insights/posts */
export const insightPostsQuerySchema = z.object({
	/** Only this post, whatever its kind. */
	id: objectIdString.optional(),
	kind: z.enum(INSIGHT_POST_KINDS).default("posts"),
	page: z.coerce.number().int().min(1).max(1000).default(1),
	player: steamIdString.optional(),
	q: z.string().trim().max(100).optional(),
	sort: z.enum(INSIGHT_POST_SORTS).default("latest"),
});
export type InsightPostsQuery = z.infer<typeof insightPostsQuerySchema>;

export const insightPostSchema = z.object({
	comments: count,
	createdAt: z.string(),
	id: z.string(),
	kind: z.enum(INSIGHT_POST_KINDS),
	likes: count,
	quotes: count,
	reposts: count,
	/** How often readers copied its link. */
	shares: count,
	/** Its first words as plain text; empty for a post of pictures only. */
	text: z.string(),
	views: count,
});
export type InsightPost = z.infer<typeof insightPostSchema>;

export const insightPostsSchema = z.object({
	items: z.array(insightPostSchema),
	nextPage: count.nullable(),
});
export type InsightPosts = z.infer<typeof insightPostsSchema>;
