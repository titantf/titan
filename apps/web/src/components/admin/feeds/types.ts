// Data shapes of the admin "News feeds" page, as the staff API sends them
// (apps/server/src/routes/admin/feeds.ts; the calls are in feeds-source.ts).
import type { NewsBotSummary } from "@/components/social/news/types";

/** One RSS feed and the bot that posts it. */
export interface AdminFeed {
	bot: NewsBotSummary;
	createdAt: string;
	/** Most posts the bot makes in one day (UTC). */
	dailyCap: number;
	/** Checks that failed in a row; 0 after a good one. */
	failures: number;
	id: string;
	/** Minutes between two checks. */
	intervalMinutes: number;
	/** Why the last check failed, in plain words; null after a good one. */
	lastError: string | null;
	/** The last check, good or bad. Null: never checked. */
	lastFetchedAt: string | null;
	/** The last time a check found an item it had not seen. */
	lastNewItemAt: string | null;
	paused: boolean;
	/** Posts still in the feed. */
	postCount: number;
	postsToday: number;
	/** Items left out today because the cap was reached. */
	skippedToday: number;
	url: string;
}

/** What the add and edit form sends. */
export interface FeedDraft {
	dailyCap: number;
	intervalMinutes: number;
	name: string;
	/** A stored copy on the site's media storage, or null for the drawn mark. */
	picture: string | null;
	url: string;
}

/** One item of a test fetch, already cleaned the way a post would be. */
export interface FeedTestItem {
	excerpt: string;
	link: string;
	picture: string | null;
	publishedAt: string;
	/** Posted before (same item id or link): a real check would skip it. */
	seen: boolean;
	title: string;
}

export type FeedTestErrorCode =
	| "HTTP_ERROR"
	| "NOT_A_FEED"
	| "PRIVATE_ADDRESS"
	| "TIMEOUT"
	| "TOO_LARGE";

/** POST /api/admin/feeds/test: nothing is posted, nothing is saved. */
export type FeedTestResult =
	| {
			bytes: number;
			/** The feed's own picture, already copied to the media storage. */
			feedPicture: string | null;
			feedTitle: string;
			items: FeedTestItem[];
			ms: number;
			/** What the cleaning did, in plain sentences. */
			notes: string[];
			ok: true;
	  }
	| { code: FeedTestErrorCode; message: string; ok: false };

export type FeedAction =
	| "create"
	| "delete"
	| "pause"
	| "resume"
	| "test"
	| "update";

/** A line of the staff audit log about a feed. */
export interface FeedLogEntry {
	action: FeedAction;
	actor: { id: string; name: string };
	at: string;
	/** What changed, e.g. "Daily cap 6 to 3."; empty for pause and resume. */
	detail: string;
	feedName: string;
	id: string;
}

export interface FeedsSnapshot {
	feeds: AdminFeed[];
	log: FeedLogEntry[];
}
