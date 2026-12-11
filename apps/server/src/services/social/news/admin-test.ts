// POST /api/admin/feeds/test: fetches an address once, under the same guard
// as the scheduled checks, and shows what a post would look like. Nothing is
// posted and no feed is saved; the feed's own picture is copied to the
// site's storage (it expires unless a feed is saved with it). Logged.
import type { FeedTestItem, FeedTestResult } from "@hype/contracts/news";
import { feedUrlKey } from "@hype/contracts/news-text";
import { NewsBotModel, NewsFeedModel } from "@hype/db";

import type { StaffActor } from "../../admin/logs";
import { isSeen, seenKeys } from "./dedupe";
import { FeedFetchError } from "./errors";
import { logFeedAction } from "./feed-log";
import { checkAddress } from "./feed-rules";
import type { FetchDeps } from "./fetch";
import { defaultFetchDeps } from "./fetch";
import { copyFeedPicture } from "./media";

/** Items a test shows (the newest). */
export const TEST_ITEMS = 10;

/** The saved feed with this address, if any (its bot decides "seen"). */
async function knownFeed(url: string) {
	const key = feedUrlKey(url);
	const feeds = await NewsFeedModel.find().select("botId url").lean();
	const feed = feeds.find((f) => feedUrlKey(f.url) === key);
	if (!feed) {
		return null;
	}
	const bot = await NewsBotModel.findById(feed.botId).select("name").lean();
	return bot ? { botId: feed.botId, name: bot.name } : null;
}

export async function testFeed(
	actor: StaffActor,
	url: string,
	deps: FetchDeps = defaultFetchDeps
): Promise<FeedTestResult> {
	const started = Date.now();
	const known = await knownFeed(url);
	let result: FeedTestResult;
	try {
		const checked = await checkAddress(url, deps);
		const items = checked.feed.items.slice(0, TEST_ITEMS);
		const seen = known ? await seenKeys(known.botId, items) : new Set<string>();
		const feedPicture = checked.feed.imageUrl
			? await copyFeedPicture(checked.feed.imageUrl, deps)
			: null;
		result = {
			bytes: checked.bytes,
			feedPicture,
			feedTitle: checked.feed.title,
			items: items.map(
				(item): FeedTestItem => ({
					excerpt: item.excerpt,
					link: item.link,
					picture: null,
					publishedAt: (item.publishedAt ?? new Date()).toISOString(),
					seen: isSeen(item, seen),
					title: item.title,
				})
			),
			ms: Date.now() - started,
			notes: checked.feed.notes,
			ok: true,
		};
	} catch (error) {
		if (!(error instanceof FeedFetchError)) {
			throw error;
		}
		result = { code: error.code, message: error.message, ok: false };
	}
	await logFeedAction(actor, {
		action: "test",
		botId: known?.botId ?? null,
		detail: result.ok
			? `${url.trim()}: ${result.items.length} items found.`
			: `${url.trim()}: ${result.message}`,
		feedName:
			known?.name ??
			(result.ok && result.feedTitle ? result.feedTitle : "New feed"),
	});
	return result;
}
