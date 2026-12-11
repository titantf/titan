// One check of one feed: fetch (guarded), parse, keep the items the bot has
// not seen, apply the caps and write one news post per item. A feed's first
// good check only marks what is there as seen ("a new feed posts nothing
// old"). Items over a cap, stale items and items already posted are marked
// seen and never queued. Failures back off (schedule.ts).
import { NEWS_FAILING_AFTER } from "@hype/contracts/news-limits";
import {
	mongoose,
	NewsBotModel,
	NewsFeedModel,
	NewsSeenModel,
	PostModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { isSeen, itemKeys, markSeen, seenKeys } from "./dedupe";
import { asFetchError, FeedFetchError } from "./errors";
import type { FetchDeps } from "./fetch";
import { defaultFetchDeps, guardedFetch } from "./fetch";
import type { ParsedFeed, ParsedItem } from "./parse-feed";
import { decodeBody, parseFeed } from "./parse-feed";
import {
	FEED_MAX_BYTES,
	FEED_TIMEOUT_MS,
	LEASE_MS,
	nextCheckAt,
	postBudget,
	STALE_AFTER_MS,
	utcDay,
} from "./schedule";

export const FEED_ACCEPT =
	"application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.1";

export type FeedDoc = mongoose.mongo.WithId<{
	botId: mongoose.Types.ObjectId;
	dailyCap: number;
	day: string;
	etag?: string | null;
	failures: number;
	intervalMinutes: number;
	lastModified?: string | null;
	postsToday: number;
	primedAt?: Date | null;
	url: string;
}>;

export interface CheckOptions {
	deps?: FetchDeps;
	now?: Date;
	/** In [0, 1): the backoff's spread. */
	random?: () => number;
	signal?: AbortSignal;
}

export interface CheckResult {
	error?: string;
	failures: number;
	posted: number;
	skipped: number;
	status: "failed" | "not_modified" | "ok" | "primed";
}

/** Fetches and parses a feed address once (the check and the admin test share it). */
export async function fetchFeed(
	url: string,
	opts: {
		deps?: FetchDeps;
		etag?: string | null;
		lastModified?: string | null;
		signal?: AbortSignal;
	} = {}
): Promise<
	| { notModified: true }
	| {
			bytes: number;
			etag: string | null;
			feed: ParsedFeed;
			lastModified: string | null;
			notModified: false;
	  }
> {
	const res = await guardedFetch(
		{
			accept: FEED_ACCEPT,
			etag: opts.etag,
			lastModified: opts.lastModified,
			maxBytes: FEED_MAX_BYTES,
			signal: opts.signal,
			timeoutMs: FEED_TIMEOUT_MS,
			url,
		},
		opts.deps ?? defaultFetchDeps
	);
	if (res.notModified) {
		return { notModified: true };
	}
	const feed = parseFeed(decodeBody(res.body, res.contentType), res.url);
	return {
		bytes: res.body.length,
		etag: res.etag,
		feed,
		lastModified: res.lastModified,
		notModified: false,
	};
}

/** Claims the feed whose check is most overdue, or null. */
export async function claimDueFeed(now: Date): Promise<FeedDoc | null> {
	return await NewsFeedModel.findOneAndUpdate(
		{
			$or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lte: now } }],
			nextFetchAt: { $lte: now },
			paused: false,
		},
		{ $set: { leaseUntil: new Date(now.getTime() + LEASE_MS) } },
		{ returnDocument: "after", sort: { nextFetchAt: 1 } }
	).lean<FeedDoc>();
}

/** Newest first; items without a date keep the feed's own order (newest first by custom). */
function newestFirst(items: ParsedItem[]): ParsedItem[] {
	return items
		.map((item, index) => ({ index, item }))
		.sort((a, b) => {
			const at = a.item.publishedAt?.getTime();
			const bt = b.item.publishedAt?.getTime();
			return at !== undefined && bt !== undefined ? bt - at : a.index - b.index;
		})
		.map((x) => x.item);
}

/** Items in this document that are new to the bot (also deduped within the document). */
async function freshItems(botId: mongoose.Types.ObjectId, items: ParsedItem[]) {
	const seen = await seenKeys(botId, items);
	const fresh: ParsedItem[] = [];
	for (const item of items) {
		if (!isSeen(item, seen)) {
			fresh.push(item);
			for (const key of itemKeys(item)) {
				seen.add(key);
			}
		}
	}
	return fresh;
}

class CapReached extends Error {}

/**
 * Writes one item as a news post, exactly once: its seen keys are inserted in
 * the same transaction (a unique index), and the daily counter is raised with
 * a guard (`postsToday < dailyCap`). Returns false when either says no.
 */
async function postItem(
	feed: FeedDoc,
	item: ParsedItem,
	createdAt: Date,
	day: string
) {
	try {
		await withTransaction(async (session) => {
			await NewsSeenModel.insertMany(
				itemKeys(item).map((key) => ({ botId: feed.botId, createdAt, key })),
				{ session }
			);
			const counted = await NewsFeedModel.updateOne(
				{ _id: feed._id, day, postsToday: { $lt: feed.dailyCap } },
				{ $inc: { postsToday: 1 } },
				{ session }
			);
			if (counted.modifiedCount !== 1) {
				throw new CapReached();
			}
			await PostModel.create(
				[
					{
						botId: feed.botId,
						createdAt,
						kind: "news",
						payload: {
							excerpt: item.excerpt,
							link: item.link,
							picture: null,
							// A date in the future is the source's mistake: never later than the post.
							publishedAt: (item.publishedAt && item.publishedAt < createdAt
								? item.publishedAt
								: createdAt
							).toISOString(),
							title: item.title,
						},
						updatedAt: createdAt,
					},
				],
				{ session }
			);
		});
		return "posted" as const;
	} catch (error) {
		if (error instanceof CapReached) {
			return "capped" as const;
		}
		if (isDuplicateKeyError(error)) {
			return "duplicate" as const;
		}
		throw error;
	}
}

/** Posts what is new in a parsed document; returns counts. */
async function ingest(feed: FeedDoc, parsed: ParsedFeed, now: Date) {
	const day = utcDay(now);
	await NewsFeedModel.updateOne(
		{ _id: feed._id, day: { $ne: day } },
		{ $set: { day, postsToday: 0, skippedToday: 0 } }
	);
	const current = await NewsFeedModel.findById(feed._id)
		.select("postsToday")
		.lean();
	const fresh = await freshItems(feed.botId, parsed.items);
	const stale = fresh.filter(
		(i) =>
			i.publishedAt && now.getTime() - i.publishedAt.getTime() > STALE_AFTER_MS
	);
	const candidates = newestFirst(fresh.filter((i) => !stale.includes(i)));
	const budget = postBudget({
		dailyCap: feed.dailyCap,
		postsToday: current?.postsToday ?? 0,
	});
	const chosen = candidates.slice(0, budget);
	const over = candidates.slice(budget);
	await markSeen(feed.botId, [...stale, ...over]);
	let posted = 0;
	let skipped = over.length;
	// Oldest first, a millisecond apart: the newest item ends on top of the feed.
	const ordered = [...chosen].reverse();
	for (const [i, item] of ordered.entries()) {
		// biome-ignore lint/performance/noAwaitInLoops: each post claims the daily cap in order
		const outcome = await postItem(
			feed,
			item,
			new Date(now.getTime() + i),
			day
		);
		if (outcome === "posted") {
			posted += 1;
		} else if (outcome === "capped") {
			skipped += 1;
			await markSeen(feed.botId, [item]);
		}
	}
	return { fresh: fresh.length, posted, skipped };
}

/** The source's description and site go on the bot (shown on its profile). */
async function refreshBot(botId: mongoose.Types.ObjectId, parsed: ParsedFeed) {
	await NewsBotModel.updateOne(
		{ _id: botId },
		{
			$set: {
				...(parsed.about ? { about: parsed.about } : {}),
				...(parsed.siteUrl ? { siteUrl: parsed.siteUrl } : {}),
			},
		}
	);
}

/**
 * Checks one claimed feed and stores the outcome on it. Never throws for a
 * fetch or parse failure (that is the feed's `lastError`); database errors
 * propagate to the job. Writes only if the address is unchanged meanwhile.
 */
export async function checkFeed(
	feed: FeedDoc,
	opts: CheckOptions = {}
): Promise<CheckResult> {
	const now = opts.now ?? new Date();
	const guard = { _id: feed._id, url: feed.url };
	try {
		const res = await fetchFeed(feed.url, {
			deps: opts.deps,
			etag: feed.primedAt ? feed.etag : null,
			lastModified: feed.primedAt ? feed.lastModified : null,
			signal: opts.signal,
		});
		const done = {
			failures: 0,
			lastError: null,
			lastFetchedAt: now,
			lastSuccessAt: now,
			nextFetchAt: nextCheckAt({
				failures: 0,
				intervalMinutes: feed.intervalMinutes,
				now,
			}),
		};
		if (res.notModified) {
			await NewsFeedModel.updateOne(guard, {
				$set: done,
				$unset: { leaseUntil: 1 },
			});
			return { failures: 0, posted: 0, skipped: 0, status: "not_modified" };
		}
		await refreshBot(feed.botId, res.feed);
		const cache = { etag: res.etag, lastModified: res.lastModified };
		if (!feed.primedAt) {
			await markSeen(feed.botId, res.feed.items);
			await NewsFeedModel.updateOne(guard, {
				$set: { ...done, ...cache, primedAt: now },
				$unset: { leaseUntil: 1 },
			});
			return { failures: 0, posted: 0, skipped: 0, status: "primed" };
		}
		const counts = await ingest(feed, res.feed, now);
		await NewsFeedModel.updateOne(guard, {
			$inc: { skippedToday: counts.skipped },
			$set: {
				...done,
				...cache,
				...(counts.fresh > 0 ? { lastNewItemAt: now } : {}),
			},
			$unset: { leaseUntil: 1 },
		});
		return {
			failures: 0,
			posted: counts.posted,
			skipped: counts.skipped,
			status: "ok",
		};
	} catch (error) {
		if (!(error instanceof FeedFetchError) && isDatabaseError(error)) {
			throw error;
		}
		const failure = asFetchError(error);
		const failures = feed.failures + 1;
		await NewsFeedModel.updateOne(guard, {
			$set: {
				failures,
				lastError: failure.message,
				lastFetchedAt: now,
				nextFetchAt: nextCheckAt({
					failures,
					intervalMinutes: feed.intervalMinutes,
					jitter: (opts.random ?? Math.random)(),
					now,
					retryAfterSeconds: failure.retryAfterSeconds,
				}),
			},
			$unset: { leaseUntil: 1 },
		});
		return {
			error: failure.message,
			failures,
			posted: 0,
			skipped: 0,
			status: "failed",
		};
	}
}

const isDatabaseError = (error: unknown): boolean =>
	error instanceof mongoose.Error ||
	(error as { name?: string } | null)?.name?.startsWith("Mongo") === true;

/** A feed just crossed into "failing": staff should look. */
export const justStartedFailing = (result: CheckResult): boolean =>
	result.status === "failed" && result.failures === NEWS_FAILING_AFTER;
