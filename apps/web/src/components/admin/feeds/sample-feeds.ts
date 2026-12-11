// Sample data for the admin "News feeds" preview. Made-up sources, staff
// names and errors: nothing here comes from a real publisher.
import {
	MAPS_BOT,
	STATUS_BOT,
	TF2_BOT,
} from "@/components/social/news/sample-news";
import type { NewsBotSummary } from "@/components/social/news/types";

import type {
	AdminFeed,
	FeedLogEntry,
	FeedTestItem,
	FeedTestResult,
} from "./types";

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

export const SAMPLE_STAFF = { id: "sample-staff-1", name: "Granary Gran" };
const OTHER_STAFF = { id: "sample-staff-2", name: "two cities" };

const PRICES_BOT: NewsBotSummary = {
	id: "bot-sample-trading-prices",
	name: "Sample: Trading prices",
	picture: null,
	slug: "sample-trading-prices",
};
const BLOG_BOT: NewsBotSummary = {
	id: "bot-sample-old-blog",
	name: "Sample: Old blog",
	picture: "/demo/news/bot-maps.svg",
	slug: "sample-old-blog",
};

/** Five feeds, one in each state the list has to show. */
export function sampleFeeds(now: number): AdminFeed[] {
	const ago = (ms: number) => new Date(now - ms).toISOString();
	const feed = (
		bot: NewsBotSummary,
		url: string,
		over: Partial<AdminFeed>
	): AdminFeed => ({
		bot,
		createdAt: ago(48 * DAY_MS),
		dailyCap: 6,
		failures: 0,
		id: `feed-${bot.slug}`,
		intervalMinutes: 30,
		lastError: null,
		lastFetchedAt: ago(9 * MINUTE_MS),
		lastNewItemAt: ago(12 * MINUTE_MS),
		paused: false,
		postCount: 0,
		postsToday: 0,
		skippedToday: 0,
		url,
		...over,
	});
	return [
		feed(TF2_BOT, "https://news.example.com/feed.xml", {
			postCount: 212,
			postsToday: 4,
		}),
		feed(STATUS_BOT, "https://status.example.net/rss", {
			dailyCap: 12,
			intervalMinutes: 15,
			lastFetchedAt: ago(4 * MINUTE_MS),
			lastNewItemAt: ago(31 * MINUTE_MS),
			postCount: 131,
			postsToday: 12,
			skippedToday: 2,
		}),
		feed(PRICES_BOT, "https://prices.example.org/feed", {
			createdAt: ago(21 * DAY_MS),
			dailyCap: 4,
			failures: 5,
			lastError: "The address answered 404 Not Found.",
			lastFetchedAt: ago(7 * MINUTE_MS),
			lastNewItemAt: ago(3 * DAY_MS),
			postCount: 38,
		}),
		feed(BLOG_BOT, "https://blog.example.net/rss.xml", {
			createdAt: ago(60 * DAY_MS),
			dailyCap: 2,
			intervalMinutes: 180,
			lastFetchedAt: ago(40 * MINUTE_MS),
			lastNewItemAt: ago(23 * DAY_MS),
			postCount: 9,
		}),
		feed(MAPS_BOT, "https://maps.example.org/atom.xml", {
			createdAt: ago(9 * DAY_MS),
			dailyCap: 3,
			intervalMinutes: 60,
			lastFetchedAt: ago(2 * DAY_MS),
			lastNewItemAt: ago(2 * DAY_MS + 80 * MINUTE_MS),
			paused: true,
			postCount: 14,
		}),
	];
}

export function sampleLog(now: number): FeedLogEntry[] {
	const entry = (
		index: number,
		minutesAgo: number,
		over: Omit<FeedLogEntry, "at" | "id">
	): FeedLogEntry => ({
		...over,
		at: new Date(now - minutesAgo * MINUTE_MS).toISOString(),
		id: `sample-log-${index}`,
	});
	return [
		entry(0, 2 * 24 * 60, {
			action: "pause",
			actor: SAMPLE_STAFF,
			detail: "",
			feedName: MAPS_BOT.name,
		}),
		entry(1, 3 * 24 * 60, {
			action: "update",
			actor: OTHER_STAFF,
			detail: "Daily cap 8 to 12.",
			feedName: STATUS_BOT.name,
		}),
		entry(2, 21 * 24 * 60, {
			action: "create",
			actor: OTHER_STAFF,
			detail: "Every 30 minutes, at most 4 posts a day.",
			feedName: PRICES_BOT.name,
		}),
	];
}

const FAILS: { code: string; match: string; message: string }[] = [
	{
		code: "PRIVATE_ADDRESS",
		match: "intranet",
		message:
			"This name points inside a private network. A feed has to be on the public web.",
	},
	{
		code: "TIMEOUT",
		match: "slow",
		message: "No answer within 10 seconds.",
	},
	{
		code: "NOT_A_FEED",
		match: "page",
		message: "This address is a web page, not an RSS or Atom feed.",
	},
	{
		code: "HTTP_ERROR",
		match: "broken",
		message: "The address answered 404 Not Found.",
	},
];

/**
 * A made-up test fetch. An address with "broken", "slow", "page" or
 * "intranet" in it fails in that way, anything else returns three items.
 */
export function sampleTest(url: string, now: number): FeedTestResult {
	const fail = FAILS.find((f) => url.toLowerCase().includes(f.match));
	if (fail) {
		return { ...fail, ok: false } as FeedTestResult;
	}
	let origin = "https://news.example.com";
	try {
		({ origin } = new URL(url));
	} catch {
		// The form refuses a bad address before it gets here.
	}
	const item = (
		minutesAgo: number,
		over: Pick<FeedTestItem, "excerpt" | "title"> & Partial<FeedTestItem>
	): FeedTestItem => ({
		link: `${origin}/sample-item-${minutesAgo}`,
		picture: null,
		publishedAt: new Date(now - minutesAgo * MINUTE_MS).toISOString(),
		seen: false,
		...over,
	});
	return {
		bytes: 48_212,
		feedPicture: "/demo/news/bot-tf2.svg",
		feedTitle: "Sample feed",
		items: [
			item(35, {
				excerpt:
					"Sample text. This is how the newest item of the feed would look as a post: the headline, a short excerpt cut at a word, the stored picture and the link back to the source.",
				picture: "/demo/news/pic-crate.svg",
				title: "Sample item: the newest headline of this feed",
			}),
			item(190, {
				excerpt: "Sample text. An item without a picture shows none.",
				title: "Sample item: one without a picture",
			}),
			item(1500, {
				excerpt: "Sample text. A real check would not post this one again.",
				seen: true,
				title: "Sample item: one that was posted before",
			}),
		],
		ms: 412,
		notes: [
			"HTML was removed from 2 titles and 3 excerpts.",
			"1 of 2 pictures was copied to the media storage. 1 was too large and is left out.",
			"1 of 3 items was posted before and would be skipped.",
		],
		ok: true,
	};
}
