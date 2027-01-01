/**
 * News bots: accounts that post headlines from one outside RSS or Atom feed
 * to the Activity feed. Request and response shapes shared by the server
 * (validation, OpenAPI) and the web client (types, through `import type`).
 * Limits live in ./news-limits and wording in ./news-text (both zod-free).
 */
import { z } from "zod";

import {
	FEED_ACTIONS,
	NEWS_DAILY_CAP_MAX,
	NEWS_DAILY_CAP_MIN,
	NEWS_INTERVALS,
	NEWS_NAME_MAX,
	NEWS_NAME_MIN,
	NEWS_URL_MAX,
} from "./news-limits";
import type { FeedSettings } from "./news-text";

export * from "./news-limits";

const iso = z.string().describe("ISO 8601 time");

/* --------------------------------- players -------------------------------- */

/** A news bot as it shows next to its posts. */
export const newsBotSummarySchema = z.object({
	id: z.string(),
	name: z.string(),
	/** A copy on the site's own storage (a site path), or null: the bot mark is drawn. */
	picture: z.string().nullable(),
	/** Profile address: /bots/<slug>. */
	slug: z.string(),
});
export type NewsBotSummary = z.infer<typeof newsBotSummarySchema>;

/**
 * The outside item a bot post carries (`FeedPost.news`). Title and excerpt
 * are plain text: the server strips all HTML before it stores them.
 */
export const newsItemSchema = z.object({
	bot: newsBotSummarySchema,
	excerpt: z.string(),
	/** Where the item lives, http(s) only. Opens in a new tab. */
	link: z.string(),
	/** Always null today: the site copies no item pictures (no hotlinking). */
	picture: z.string().nullable(),
	publishedAt: iso,
	title: z.string(),
});
export type NewsItem = z.infer<typeof newsItemSchema>;

/**
 * What the feed shows. "users" is what players wrote, "news" what bots
 * posted, "following" the posts of the viewer and the players they follow
 * (like X's Following tab; empty when signed out), "guild" the posts and the
 * founding post of the viewer's guild (empty without a guild). "trending" and
 * "foryou" are ranked, not by date: the posts with the most likes and
 * comments lately, and posts close to the viewer (Trending when signed out).
 */
export const FEED_SCOPES = [
	"all",
	"users",
	"news",
	"following",
	"guild",
	"trending",
	"foryou",
] as const;
export type FeedScope = (typeof FEED_SCOPES)[number];

/** The player's own news choices. */
export const newsPrefsSchema = z.object({
	/** Hide every news post, in every scope. */
	hideAll: z.boolean(),
	/** Bots whose posts the player does not see. */
	muted: z.array(newsBotSummarySchema),
});
export type NewsPrefs = z.infer<typeof newsPrefsSchema>;

/**
 * "active" posts on its schedule, "paused" was stopped by staff and can
 * resume, "ended" had its feed deleted and only keeps its old posts.
 */
export const BOT_STATUSES = ["active", "paused", "ended"] as const;
export type BotStatus = (typeof BOT_STATUSES)[number];

/** GET /api/social/bots/:slug. `latest` holds feed posts (GET /feed items). */
export const botProfileSchema = z.object({
	/** The source's own description, plain text. */
	about: z.string(),
	bot: newsBotSummarySchema,
	/** Staff (admin+) see a link to the admin page. */
	canManage: z.boolean(),
	/** Most posts it may make in a day; 0 once its feed is deleted. */
	dailyCap: z.number().int(),
	firstPostAt: iso.nullable(),
	latest: z.array(z.record(z.string(), z.unknown())),
	muted: z.boolean(),
	postCount: z.number().int(),
	/** The source's own site, for "Posts from example.com". */
	siteUrl: z.string(),
	status: z.enum(BOT_STATUSES),
});
/** The profile with `latest` typed as the client's feed post. */
export type BotProfileOf<Post> = Omit<
	z.infer<typeof botProfileSchema>,
	"latest"
> & { latest: Post[] };

export const botMuteBodySchema = z.object({ muted: z.boolean() });
export const botMuteResponseSchema = botMuteBodySchema;
export const newsPrefsPatchSchema = z.object({ hideAll: z.boolean() });

/* ---------------------------------- staff --------------------------------- */

/** One RSS or Atom feed and the bot that posts it. */
export const adminFeedSchema = z.object({
	bot: newsBotSummarySchema,
	createdAt: iso,
	/** Most posts the bot makes in one day (UTC). */
	dailyCap: z.number().int(),
	/** Checks that failed in a row; 0 after a good one. */
	failures: z.number().int(),
	id: z.string(),
	/** Minutes between two checks. */
	intervalMinutes: z.number().int(),
	/** Why the last check failed, in plain words; null after a good one. */
	lastError: z.string().nullable(),
	/** The last check, good or bad. Null: never checked. */
	lastFetchedAt: iso.nullable(),
	/** The last time a check found an item it had not seen. */
	lastNewItemAt: iso.nullable(),
	/** When the next check is due (later than one interval while backing off). */
	nextFetchAt: iso.nullable(),
	paused: z.boolean(),
	/** Posts still in the feed. */
	postCount: z.number().int(),
	postsToday: z.number().int(),
	/** Items left out today because a cap was reached. */
	skippedToday: z.number().int(),
	url: z.string(),
});
export type AdminFeed = z.infer<typeof adminFeedSchema>;

const feedUrlSchema = z.string().trim().min(1).max(NEWS_URL_MAX);
/** A picture is a site path the server handed out (`/api/social/news/media/<id>`), or null. */
const pictureSchema = z.string().trim().max(200).nullable();

/** What the add and edit form sends. */
export const feedDraftSchema = z.object({
	dailyCap: z.number().int().min(NEWS_DAILY_CAP_MIN).max(NEWS_DAILY_CAP_MAX),
	intervalMinutes: z
		.number()
		.int()
		.refine((n) => (NEWS_INTERVALS as readonly number[]).includes(n), {
			message: "Pick one of the listed times.",
		}),
	name: z.string().trim().min(NEWS_NAME_MIN).max(NEWS_NAME_MAX),
	picture: pictureSchema,
	url: feedUrlSchema,
}) satisfies z.ZodType<FeedSettings>;
export type FeedDraft = z.infer<typeof feedDraftSchema>;

/** PATCH /api/admin/feeds/:id: the changed settings, or only `{ paused }`. */
export const feedPatchSchema = z.union([
	z.object({ paused: z.boolean() }).strict(),
	feedDraftSchema.partial(),
]);
export type FeedPatch = z.infer<typeof feedPatchSchema>;

export const feedTestBodySchema = z.object({ url: feedUrlSchema });
export const feedDeleteBodySchema = z.object({ removePosts: z.boolean() });

/** One item of a test fetch, already cleaned the way a post would be. */
export const feedTestItemSchema = z.object({
	excerpt: z.string(),
	link: z.string(),
	picture: z.string().nullable(),
	publishedAt: iso,
	/** Posted before (same item id or link): a real check would skip it. */
	seen: z.boolean(),
	title: z.string(),
});
export type FeedTestItem = z.infer<typeof feedTestItemSchema>;

export const FEED_FETCH_ERROR_CODES = [
	"BAD_ADDRESS",
	"HTTP_ERROR",
	"NOT_A_FEED",
	"PRIVATE_ADDRESS",
	"TIMEOUT",
	"TOO_LARGE",
	"UNREACHABLE",
] as const;
export type FeedTestErrorCode = (typeof FEED_FETCH_ERROR_CODES)[number];

/** POST /api/admin/feeds/test: nothing is posted, nothing is saved. */
export const feedTestResultSchema = z.discriminatedUnion("ok", [
	z.object({
		bytes: z.number().int(),
		/** The feed's own picture, already copied to the site's storage. */
		feedPicture: z.string().nullable(),
		feedTitle: z.string(),
		items: z.array(feedTestItemSchema),
		ms: z.number().int(),
		/** What the cleaning did, in plain sentences. */
		notes: z.array(z.string()),
		ok: z.literal(true),
	}),
	z.object({
		code: z.enum(FEED_FETCH_ERROR_CODES),
		message: z.string(),
		ok: z.literal(false),
	}),
]);
export type FeedTestResult = z.infer<typeof feedTestResultSchema>;

export type FeedAction = (typeof FEED_ACTIONS)[number];

/** A line of the staff audit log about a feed. */
export const feedLogEntrySchema = z.object({
	action: z.enum(FEED_ACTIONS),
	actor: z.object({ id: z.string(), name: z.string() }),
	at: iso,
	/** What changed, e.g. "Daily cap 6 to 3."; empty for pause and resume. */
	detail: z.string(),
	feedName: z.string(),
	id: z.string(),
});
export type FeedLogEntry = z.infer<typeof feedLogEntrySchema>;

/** GET /api/admin/feeds. */
export const feedsSnapshotSchema = z.object({
	feeds: z.array(adminFeedSchema),
	log: z.array(feedLogEntrySchema),
});
export type FeedsSnapshot = z.infer<typeof feedsSnapshotSchema>;

/** POST /api/admin/feeds/picture. */
export const feedPictureUploadSchema = z.object({ url: z.string() });
export type FeedPictureUpload = z.infer<typeof feedPictureUploadSchema>;
