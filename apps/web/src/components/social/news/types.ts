// Data shapes for news bots in the Activity feed. Proposed: the server does
// not return any of this yet (see HANDOFF.md). A news bot is an account that
// posts headlines from one outside RSS feed; its posts are normal feed posts
// with a `news` part.
import type { FeedPost } from "../types";

/** A news bot as it shows next to its posts. */
export interface NewsBotSummary {
	id: string;
	name: string;
	/** A copy on the site's media storage, or null: the bot mark is drawn. */
	picture: string | null;
	/** Profile address: /bots/<slug>. */
	slug: string;
}

/**
 * The outside item a bot post carries (`FeedPost.news`). Title and excerpt
 * are plain text: the server strips all HTML before it stores them.
 */
export interface NewsItem {
	bot: NewsBotSummary;
	excerpt: string;
	/** Where the item lives, http(s) only. Opens in a new tab. */
	link: string;
	/** A copy on the site's media storage, never the publisher's address. */
	picture: string | null;
	publishedAt: string;
	title: string;
}

/** A feed post written by a bot: no author, no system headline, `news` set. */
export type NewsPost = FeedPost & { news: NewsItem };

/**
 * What the feed shows. "users" is today's "Posts only"; "following" is posts
 * by the players the viewer follows (signed in only).
 */
export type { FeedScope } from "@hype/contracts/news";

/** The player's own choices (part of the settings response). */
export interface NewsPrefs {
	/** Hide every news post, in every scope. */
	hideAll: boolean;
	/** Bots whose posts the player does not see. */
	muted: NewsBotSummary[];
}

/**
 * "active" posts on its schedule, "paused" was stopped by staff and can
 * resume, "ended" had its feed deleted and only keeps its old posts.
 */
export type BotStatus = "active" | "paused" | "ended";

/** GET /api/social/bots/<slug>: the bot's small profile. */
export interface BotProfile {
	/** One or two plain sentences written by staff. */
	about: string;
	bot: NewsBotSummary;
	/** Staff see a link to the admin page. */
	canManage: boolean;
	/** Most posts it may make in a day. */
	dailyCap: number;
	firstPostAt: string | null;
	latest: NewsPost[];
	muted: boolean;
	postCount: number;
	/** The source's own site, for "Posts from example.com". */
	siteUrl: string;
	status: BotStatus;
}
