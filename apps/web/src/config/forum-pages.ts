import type { ThreadFeed } from "@hype/contracts/forum";
import type { Route } from "next";

/** The forum's views: its overview and one page per feed. */
export type NavFeed = ThreadFeed | "overview";

/**
 * A tab of the forum's menu: a feed of threads, or the community votes, which
 * have pages of their own (#1923, VOTES_PAGES in ./workshop-pages).
 */
export type ForumTab = NavFeed | "votes";

interface ForumFeedPage {
	description: string;
	/** Its name in the forum's menu. */
	label: string;
	/**
	 * In search results and the sitemap. Not a player's own lists, and not
	 * What's New, whose threads are the overview's.
	 */
	listed: boolean;
	/** The last part of its address; null for the overview, the forum itself. */
	slug: string | null;
	title: string;
}

/**
 * The pages of the forum (#1637): the one list behind its menu, titles,
 * descriptions, the sitemap and the redirects of the old `?feed=` links
 * (lib/addresses/community.ts). What's New is `/forum/latest`, as
 * `/forum/new` is the form for a new thread.
 */
export const FORUM_FEEDS: Readonly<Record<NavFeed, ForumFeedPage>> = {
	archive: {
		description:
			"Older threads of the titan.tf forum that went quiet: guides, stories and answers from the Titan Team Fortress 2 community, still there to read.",
		label: "Archive",
		listed: true,
		slug: "archive",
		title: "Forum archive",
	},
	new: {
		description:
			"The newest threads of the titan.tf forum, live as players post them.",
		label: "What's New",
		listed: false,
		slug: "latest",
		title: "New forum threads",
	},
	overview: {
		description: "Discussions, guides, suggestions and announcements.",
		label: "Overview",
		listed: true,
		slug: null,
		title: "Forum",
	},
	recent: {
		description:
			"The titan.tf forum threads with the newest replies first: what the Titan Team Fortress 2 community is talking about right now, live as players answer.",
		label: "Recent Activity",
		listed: true,
		slug: "recent",
		title: "Recent forum activity",
	},
	search: {
		description:
			"Search the threads and replies of the titan.tf forum by text, tag and date.",
		label: "Search",
		listed: false,
		slug: "search",
		title: "Search the forum",
	},
	solved: {
		description:
			"Questions on the titan.tf forum that have an accepted answer: help with the Titan Team Fortress 2 servers, items, trading and the site, latest first.",
		label: "Solved",
		listed: true,
		slug: "solved",
		title: "Solved forum threads",
	},
	subscribed: {
		description: "The forum threads you follow. Only you see this list.",
		label: "Subscribed",
		listed: false,
		slug: "subscribed",
		title: "Subscribed threads",
	},
	top: {
		description:
			"The most viewed threads of the titan.tf forum: guides, suggestions and discussions the Titan Team Fortress 2 community keeps coming back to.",
		label: "Top",
		listed: true,
		slug: "top",
		title: "Top forum threads",
	},
	trending: {
		description:
			"The forum threads the Titan Team Fortress 2 community likes and answers the most right now: discussions, guides, suggestions and announcements.",
		label: "Trending",
		listed: true,
		slug: "trending",
		title: "Trending forum threads",
	},
};

/** A feed's page, on the whole forum or on one tag. */
export const feedHref = (feed: NavFeed, categoryId?: string | null): Route => {
	const base = categoryId ? `/forum/category/${categoryId}` : "/forum";
	const { slug } = FORUM_FEEDS[feed];
	return (slug ? `${base}/${slug}` : base) as Route;
};

/**
 * Where the tag menu goes: the feed you are on, for that tag or all of them.
 * Votes have no tags, and Search has its own category menu that keeps the
 * words, so both go to the tag's overview.
 */
export const tagHref = (active: ForumTab, categoryId: string | null): Route =>
	feedHref(
		active === "search" || active === "votes" ? "overview" : active,
		categoryId
	);

const FEEDS = Object.keys(FORUM_FEEDS) as NavFeed[];

/** The feed an address names (`latest`); null when there is none. */
export const feedOfSlug = (slug: string): NavFeed | null =>
	FEEDS.find((feed) => FORUM_FEEDS[feed].slug === slug) ?? null;

/** The feeds in the sitemap, besides the overview. */
export const LISTED_FEED_PATHS: readonly string[] = FEEDS.filter(
	(feed) => FORUM_FEEDS[feed].listed && feed !== "overview"
).map((feed) => feedHref(feed));
