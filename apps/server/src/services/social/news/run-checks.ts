// The scheduled side of news bots: every minute, check the feeds that are
// due, most overdue first, one at a time, at most `NEWS_CHECKS_PER_RUN`.
// Each feed is claimed with a lease (ingest.ts claimDueFeed), so two runs or
// two replicas never fetch the same feed at once.
import { NEWS_CHECKS_PER_RUN } from "@hype/contracts/news-limits";
import { NewsBotModel } from "@hype/db";
import type { CheckOptions } from "./ingest";
import { checkFeed, claimDueFeed, justStartedFailing } from "./ingest";

export interface RunSummary {
	checked: number;
	failed: number;
	posted: number;
	skipped: number;
	/** Bots whose feed just reached the failing threshold. */
	startedFailing: string[];
}

/** Checks due feeds until none is due, the run cap is hit or `signal` aborts. */
export async function runDueChecks(
	opts: CheckOptions & { limit?: number; now?: Date } = {}
): Promise<RunSummary> {
	const summary: RunSummary = {
		checked: 0,
		failed: 0,
		posted: 0,
		skipped: 0,
		startedFailing: [],
	};
	const limit = opts.limit ?? NEWS_CHECKS_PER_RUN;
	while (summary.checked < limit && !opts.signal?.aborted) {
		const now = opts.now ?? new Date();
		// biome-ignore lint/performance/noAwaitInLoops: one feed at a time keeps outside traffic low
		const feed = await claimDueFeed(now);
		if (!feed) {
			break;
		}
		const result = await checkFeed(feed, { ...opts, now });
		summary.checked += 1;
		summary.posted += result.posted;
		summary.skipped += result.skipped;
		if (result.status === "failed") {
			summary.failed += 1;
		}
		if (justStartedFailing(result)) {
			const bot = await NewsBotModel.findById(feed.botId).select("name").lean();
			summary.startedFailing.push(bot?.name ?? String(feed.botId));
		}
	}
	return summary;
}
