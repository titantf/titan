/**
 * Social package contracts (activity feed, blog / patches, profiles) shared by
 * the server (validation) and the web / native clients (types).
 */
import { z } from "zod";

import type { FlairLoadout } from "./flair-catalog";
import type { NameTags } from "./name-tags";
import type { PlayerMarkFields } from "./player-marks";
import type { StaffBadge } from "./role-marks";
import { REPLY_AUDIENCES, type ReplyAudience } from "./social-limits";
import type { TitleRef } from "./titles-catalog";

export {
	COMMENT_MAX_LENGTH,
	LEVEL_TAGS_MAX,
	PLAYER_CARDS_MAX,
	POST_MAX_LENGTH,
	REPLY_AUDIENCES,
	type ReplyAudience,
} from "./social-limits";

/** `{ content }` body of posts (also in a guestbook) and comments. */
export const contentBodySchema = (max: number) =>
	z.object({
		content: z.string().trim().min(1, "You cannot post nothing!").max(max),
	});
export type ContentBody = z.infer<ReturnType<typeof contentBodySchema>>;

/** Idempotent binary state: `PUT …/like { liked }`. */
export const likeBodySchema = z.object({ liked: z.boolean() });
export type LikeBody = z.infer<typeof likeBodySchema>;

/** Idempotent binary state: `PUT /api/social/posts/:id/repost { reposted }` (#789). */
export const repostBodySchema = z.object({ reposted: z.boolean() });
export type RepostBody = z.infer<typeof repostBodySchema>;

/** Its answer: the viewer's repost, and how many reposts the post has now. */
export const repostResultSchema = z.object({
	repostCount: z.number().int(),
	reposted: z.boolean(),
});
export type RepostResult = z.infer<typeof repostResultSchema>;

/** The post a new post quotes (#789). Left out: none. */
export const quoteChoiceSchema = z.object({
	quotedPostId: z
		.string()
		.regex(/^[a-f\d]{24}$/iu, "Not a post")
		.optional(),
});

/** How a feed post was passed on, and what it quotes (#789). */
export interface PostShares<Post> {
	/** The viewer may repost and quote it. */
	canShare: boolean;
	/**
	 * The post it quotes. `post` is null when the reader may not open that one
	 * any more: removed, kept to a guild, or by a player they blocked.
	 */
	quote: { post: Post | null } | null;
	quoteCount: number;
	repostCount: number;
	/** The viewer reposted it. */
	reposted: boolean;
}

/** A post in a list because somebody reposted it (#789). */
export interface RepostedBy<Author> {
	/** When they reposted it. */
	at: string;
	by: Author;
	/** The id of the repost itself: where polling for newer posts goes on. */
	id: string;
}

/** Idempotent binary state: `PUT …/subscription { subscribed }`. */
export const subscriptionBodySchema = z.object({ subscribed: z.boolean() });
export type SubscriptionBody = z.infer<typeof subscriptionBodySchema>;

/**
 * Idempotent pin state of a post: `PUT /api/social/staff/posts/:id/pin`
 * (home feed, staff, #811) and `PUT /api/guilds/:tag/posts/:postId/pin`
 * (guild page, officers, #688). Also the answer of the home pin.
 */
export const pinPostSchema = z.object({ pinned: z.boolean() });
export type PinPostBody = z.infer<typeof pinPostSchema>;

/** A post's reply settings, picked when it is written (left out: open). */
export const replyOptionsSchema = z.object({
	/** Others may react to the post and its comments (#6345). Left out: no. */
	allowReactions: z.boolean().optional(),
	/** Replies wait for the author's approval before they show. */
	approveReplies: z.boolean().optional(),
	replyAudience: z.enum(REPLY_AUDIENCES).optional(),
});
export type ReplyOptions = z.infer<typeof replyOptionsSchema>;

/** PATCH /api/social/posts/:id/options answer: the post's settings now. */
export const postOptionsResponseSchema = z.object({
	options: z.object({
		allowReactions: z.boolean(),
		approveReplies: z.boolean(),
		/** null: not a guild page post. */
		guildOnly: z.boolean().nullable(),
		replyAudience: z.enum(REPLY_AUDIENCES),
	}),
});
export type PostOptionsResponse = z.infer<typeof postOptionsResponseSchema>;

/** A comment or reply as the API sends it. */
const commentRowSchema = z.looseObject({
	createdAt: z.string(),
	html: z.string(),
	id: z.string(),
	message: z.string(),
	postId: z.string(),
});

/**
 * GET /api/social/comments/:id (#1416): one comment as its own page shows it,
 * with the post it is under, what it answers (from the top-level comment
 * down; without `comment` when that one was removed) and the newest replies
 * below it; `nextCursor` reads the older ones.
 */
export const replyThreadResponseSchema = z.object({
	ancestors: z.array(
		z.object({ comment: commentRowSchema.optional(), id: z.string() })
	),
	comment: commentRowSchema,
	following: z.array(z.string()),
	nextCursor: z.string().nullable(),
	post: z.looseObject({ createdAt: z.string(), id: z.string() }),
	replies: z.array(commentRowSchema),
	rules: z.looseObject({ canReply: z.boolean() }),
});

/**
 * GET /api/social/pages/:type/:id/comments (#1636): a page's newest comments,
 * oldest first; `nextCursor` reads the older ones.
 */
export const pageCommentsResponseSchema = z.object({
	following: z.array(z.string()),
	items: z.array(commentRowSchema),
	nextCursor: z.string().nullable(),
	rules: z.looseObject({ canReply: z.boolean() }),
});

/** POST /api/social/pages/:type/:id/comments: the new comment. */
export const addedCommentSchema = z.looseObject({ comment: commentRowSchema });

/** POST /api/social/pending-replies/:id/approve: the comment it became. */
export const approvedReplySchema = z.object({
	comment: commentRowSchema,
});

/** DELETE /api/social/pending-replies/:id: declined or taken back. */
export const droppedReplySchema = z.object({ dropped: z.literal(true) });

/** PATCH /api/social/posts/:id/options: the author changes them later. */
export const postOptionsBodySchema = replyOptionsSchema.extend({
	/** A post on a guild page only: true keeps it to the guild's members. */
	guildOnly: z.boolean().optional(),
});
export type PostOptionsBody = z.infer<typeof postOptionsBodySchema>;

/** What a post's comment list says about replying to it. */
export interface ReplyRules {
	approveReplies: boolean;
	/** The viewer may reply (signed in, allowed by the post's setting). */
	canReply: boolean;
	/** Nobody may reply: the post is a patch note, and those are an archive. */
	closed: boolean;
	replyAudience: ReplyAudience;
	/** The author's guild, where its members may reply (null: they left it). */
	replyGuild: string | null;
	/** The viewer wrote the post: they approve or decline held replies. */
	reviewsReplies: boolean;
}

/** `POST /api/social/blog/:id/view` and `/patches/:number/view`. */
export interface ViewResponse {
	viewCount: number;
}

/* ------------------------------ profile analysis ------------------------- */

/** Legacy profiles.php Analysis tab windows: 24 h (by hour), 7 d (by day), 1 M / all (by weekday). */
export const ANALYSIS_RANGES = ["day", "week", "month", "all"] as const;
export type AnalysisRange = (typeof ANALYSIS_RANGES)[number];

export const analysisQuerySchema = z.object({
	range: z.enum(ANALYSIS_RANGES).default("week"),
	/** The zone hours and days are grouped in; UTC without one. */
	timezone: z.string().max(64).optional(),
});

export interface AnalysisBucket {
	/** "00:00".."23:00" (day), "YYYY-MM-DD" (week) or "Monday".."Sunday". */
	label: string;
	/** Seconds played in sessions that ended in this bucket. */
	seconds: number;
	/** Connects in this bucket. */
	sessions: number;
}

export interface AnalysisServer {
	ip: string;
	seconds: number;
	server: string;
	sessions: number;
}

/** Legacy `mostactive` seconds per team. */
export interface Playtime {
	blu: number;
	red: number;
	spectator: number;
	total: number;
}

/** `GET /api/social/profiles/:steamId/analysis?range=`. */
export interface ProfileAnalysis {
	buckets: AnalysisBucket[];
	playtime: Playtime | null;
	range: AnalysisRange;
	servers: AnalysisServer[];
}

/* ------------------------------ profile activity ------------------------- */

/** Days in the profile activity graph: 53 weeks, a year on a contribution graph. */
export const ACTIVITY_GRAPH_DAYS = 371;

/** One UTC day of the profile activity graph. Days without play are left out. */
export interface ActivityDay {
	/** "YYYY-MM-DD" (UTC). */
	date: string;
	/** Seconds played in sessions that ended on this day. */
	seconds: number;
	/** Sessions that ended on this day. */
	sessions: number;
	/** XP earned on this day. Absent on days before XP was recorded per day. */
	xp?: number;
}

/** `GET /api/social/profiles/:steamId/activity`. */
export interface ProfileActivity {
	days: ActivityDay[];
	/** First day of the window, "YYYY-MM-DD" (UTC). */
	from: string;
	/** Last day of the window (today, UTC), "YYYY-MM-DD". */
	to: string;
}

/** `GET /api/social/streaks`: the fire behind avatars. */
export interface PlayStreaks {
	/** Play streak in days by SteamID64 (a missed day takes one day off); only 2 days and up, public profiles only. */
	streaks: Record<string, number>;
}

/** `GET /api/social/levels?ids=`: the level next to player pictures and names. */
export interface LevelTags {
	/**
	 * Career level by SteamID64, with the rebirth count of players who have one,
	 * and the staff or Titan+ badge (#1502; `plus` with a staff badge: both),
	 * Contributor mark and guild tag of those who have them (#766), and the
	 * flair of those who wear any (#1604).
	 * A player without a profile is not in it.
	 */
	levels: Record<
		string,
		{
			badge?: StaffBadge;
			flair?: FlairLoadout;
			level: number;
			rebirths?: number;
		} & PlayerMarkFields
	>;
}

/**
 * Everything the site shows beside a player's name and picture (#1470); the
 * same for every viewer, and public for a private profile too.
 */
export interface PlayerCard extends PlayerMarkFields {
	avatar: string;
	/** Staff or Titan+ mark, null for everyone else. */
	badge: { kind: "root" | "admin" | "mod" | "plus"; label: string } | null;
	/** True while it is this player's birthday in their own time zone. */
	birthday: boolean;
	/** Equipped flair ids (name style, frame), null when nothing is worn. */
	flair: FlairLoadout | null;
	level: number;
	name: string;
	nameColor: string;
	plus: boolean;
	/** Rebirths so far. Absent without one. */
	rebirths?: number;
	steamId: string;
	/** Name tags of the active loadout preset, null when none is worn. */
	tags: NameTags | null;
	/** The title beside their name, absent without one. */
	title?: TitleRef;
}

/** `GET /api/social/players?ids=`: the player cards of a list of guests. */
export interface PlayerCards {
	/** By SteamID64. A player without a profile is not in it. */
	players: Record<string, PlayerCard>;
}

/** One row of `GET /api/social/profiles/:steamId/sessions` (cursor page). */
export interface ProfileSession {
	endedAt: string;
	id: string;
	ip: string;
	map: string;
	reason: string;
	seconds: number;
	server: string;
}
