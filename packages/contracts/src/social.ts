/**
 * Social package contracts (activity feed, blog / patches, profiles) shared by
 * the server (validation) and the web / native clients (types).
 */
import { z } from "zod";

export {
	COMMENT_MAX_LENGTH,
	POST_MAX_LENGTH,
	PROFILE_COMMENT_MAX_LENGTH,
} from "./social-limits";

/** `{ content }` body of posts, comments and wall comments. */
export const contentBodySchema = (max: number) =>
	z.object({
		content: z.string().trim().min(1, "You cannot post nothing!").max(max),
	});
export type ContentBody = z.infer<ReturnType<typeof contentBodySchema>>;

/** Idempotent binary state: `PUT …/like { liked }`. */
export const likeBodySchema = z.object({ liked: z.boolean() });
export type LikeBody = z.infer<typeof likeBodySchema>;

/** Idempotent binary state: `PUT …/subscription { subscribed }`. */
export const subscriptionBodySchema = z.object({ subscribed: z.boolean() });
export type SubscriptionBody = z.infer<typeof subscriptionBodySchema>;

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
