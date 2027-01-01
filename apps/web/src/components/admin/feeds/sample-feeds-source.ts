// The dev preview's stand-in for the staff API: the "News feeds" page on
// sample data kept in memory. Only the gated preview may import this file.
import { describeChanges, draftOf, intervalLabel } from "./feed-health";
import type { FeedsSource } from "./feeds-source";
import {
	SAMPLE_STAFF,
	sampleFeeds,
	sampleLog,
	sampleTest,
} from "./sample-feeds";
import type {
	AdminFeed,
	FeedAction,
	FeedLogEntry,
	FeedsSnapshot,
} from "./types";

const wait = (ms: number) =>
	new Promise((resolve) => {
		setTimeout(resolve, ms);
	});

export type SampleFeedsState = "busy" | "empty" | "error" | "loading";

/**
 * In-memory sample data for the preview page. Changes are lost on reload.
 * "empty" starts with no feed, "loading" never answers, "error" fails.
 */
export function createSampleFeedsSource(
	now: number,
	state: SampleFeedsState = "busy"
): FeedsSource {
	let feeds = state === "empty" ? [] : sampleFeeds(now);
	let log = state === "empty" ? [] : sampleLog(now);
	const write = (action: FeedAction, feedName: string, detail: string) => {
		const entry: FeedLogEntry = {
			action,
			actor: SAMPLE_STAFF,
			at: new Date().toISOString(),
			detail,
			feedName,
			id: `sample-log-new-${log.length}`,
		};
		log = [entry, ...log];
	};
	const find = (id: string): AdminFeed => {
		const feed = feeds.find((f) => f.id === id);
		if (!feed) {
			throw new Error("This feed no longer exists.");
		}
		return feed;
	};
	return {
		async create(draft) {
			await wait(250);
			const slug = `sample-new-${feeds.length}`;
			const feed: AdminFeed = {
				bot: {
					id: `bot-${slug}`,
					name: draft.name.trim(),
					picture: draft.picture,
					slug,
				},
				createdAt: new Date().toISOString(),
				dailyCap: draft.dailyCap,
				failures: 0,
				id: `feed-${slug}`,
				intervalMinutes: draft.intervalMinutes,
				lastError: null,
				lastFetchedAt: null,
				lastNewItemAt: null,
				paused: false,
				postCount: 0,
				postsToday: 0,
				skippedToday: 0,
				url: draft.url.trim(),
			};
			feeds = [feed, ...feeds];
			write(
				"create",
				feed.bot.name,
				`${intervalLabel(feed.intervalMinutes)}, at most ${feed.dailyCap} posts a day.`
			);
			return feed;
		},
		load: () => {
			if (state === "loading") {
				return new Promise<FeedsSnapshot>(() => undefined);
			}
			if (state === "error") {
				return Promise.reject(new Error("The feed list did not load."));
			}
			return Promise.resolve({ feeds, log });
		},
		notice:
			'Sample data. Nothing is fetched or saved. To see a failed test, use an address with "broken", "slow", "page" or "intranet" in it.',
		async remove(id, removePosts) {
			await wait(250);
			const feed = find(id);
			feeds = feeds.filter((f) => f.id !== id);
			write(
				"delete",
				feed.bot.name,
				removePosts
					? `Deleted with its ${feed.postCount} posts.`
					: `Deleted. Its ${feed.postCount} posts stay.`
			);
		},
		async setPaused(id, paused) {
			await wait(200);
			const feed = find(id);
			feeds = feeds.map((f) => (f.id === id ? { ...f, paused } : f));
			write(paused ? "pause" : "resume", feed.bot.name, "");
		},
		async test(url) {
			await wait(700);
			const result = sampleTest(url, now);
			const known = feeds.find((f) => f.url === url);
			write(
				"test",
				known?.bot.name ?? url,
				result.ok ? `${result.items.length} items found.` : result.message
			);
			return result;
		},
		async update(id, changes) {
			await wait(250);
			const before = find(id);
			const draft = { ...draftOf(before), ...changes };
			const next: AdminFeed = {
				...before,
				bot: { ...before.bot, name: draft.name.trim(), picture: draft.picture },
				dailyCap: draft.dailyCap,
				intervalMinutes: draft.intervalMinutes,
				url: draft.url.trim(),
			};
			feeds = feeds.map((f) => (f.id === id ? next : f));
			write(
				"update",
				next.bot.name,
				describeChanges(draftOf(before), draft) || "Saved with no changes."
			);
			return next;
		},
		async uploadPicture() {
			await wait(400);
			// The sample keeps no file: it answers with a sample picture.
			return "/demo/news/bot-maps.svg";
		},
	};
}
