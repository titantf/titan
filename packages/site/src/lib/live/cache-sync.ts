/**
 * What the live stream does to the query cache: a hint invalidates its
 * topic's keys, a resync invalidates every live key, and losing the stream
 * refetches the queries it covered (their poll timers still run at the slow
 * safety interval; a fetch re-arms them at the fallback interval). A hidden
 * tab only marks queries stale and refetches them when it is shown again,
 * as polling did (TanStack does not poll hidden tabs). A poll that was due
 * while the tab was hidden is made up for then too. Used by the website's
 * tabs and by Titan Desktop for the pages it shares with the website.
 */
import type { LiveHint } from "@hype/contracts/live";
import { hashKey, type Query, type QueryClient } from "@tanstack/react-query";
import type { LiveState } from "./status-store";
import { isLiveKey, isLivePaused, keysForHint, liveCoversKey } from "./topics";

export interface LiveCacheSync {
	hints: (hints: LiveHint[]) => void;
	/** Hints may have been missed: refresh every live query. */
	resync: () => void;
	/**
	 * The tab was shown again: fetch what hints marked stale meanwhile, and
	 * what a poll would have read if the tab had been on screen.
	 */
	shown: () => void;
	/**
	 * The page's first stream is open and hints cover everything since the page
	 * began to load: refresh only what the page did not ask for itself (it came
	 * with the page, which a cache may have kept) and what failed.
	 */
	started: () => void;
	state: (state: LiveState) => void;
	/** Ends the watch on what the page asks for. */
	stop: () => void;
}

const ignore = () => undefined;

/** Whether a view of `query` polls it and its data is older than one turn. */
const missedPoll = (query: Query): boolean => {
	const age = Date.now() - query.state.dataUpdatedAt;
	return query.observers.some(({ options }) => {
		const { enabled, refetchInterval } = options;
		const every =
			typeof refetchInterval === "function"
				? refetchInterval(query)
				: refetchInterval;
		return (
			enabled !== false &&
			typeof every === "number" &&
			every > 0 &&
			age >= every
		);
	});
};

export function createLiveCacheSync(
	client: QueryClient,
	isHidden: () => boolean
): LiveCacheSync {
	/** The last `open` or `fallback` state (`connecting` changes nothing yet). */
	let settled: LiveState | null = null;
	const refetchType = () => (isHidden() ? "none" : "active");
	const live = (query: Query) =>
		isLiveKey(query.queryKey) && !isLivePaused(query);
	/** The queries this page has asked the server for. */
	const asked = new WeakSet<Query>();
	const cache = client.getQueryCache();
	for (const query of cache.getAll()) {
		if (query.state.fetchStatus !== "idle") {
			asked.add(query);
		}
	}
	const stop = cache.subscribe((event) => {
		if (event.type === "updated" && event.action.type === "fetch") {
			asked.add(event.query);
		}
	});

	return {
		hints(hints) {
			const seen = new Set<string>();
			for (const queryKey of hints.flatMap(keysForHint)) {
				const hash = hashKey(queryKey);
				if (seen.has(hash)) {
					continue;
				}
				seen.add(hash);
				client
					.invalidateQueries({
						predicate: (query) => !isLivePaused(query),
						queryKey,
						refetchType: refetchType(),
					})
					.catch(ignore);
			}
		},
		resync() {
			client
				.invalidateQueries({ predicate: live, refetchType: refetchType() })
				.catch(ignore);
		},
		shown() {
			const stale = (query: Query) => live(query) && query.state.isInvalidated;
			client.refetchQueries({ predicate: stale, type: "active" }).catch(ignore);
			client
				.refetchQueries(
					{
						predicate: (query) =>
							!(isLivePaused(query) || stale(query)) && missedPoll(query),
						type: "active",
					},
					{ cancelRefetch: false }
				)
				.catch(ignore);
		},
		started() {
			client
				.invalidateQueries({
					predicate: (query) =>
						live(query) &&
						!(asked.has(query) && query.state.status !== "error"),
					refetchType: refetchType(),
				})
				.catch(ignore);
		},
		state(next) {
			if (next.status === "connecting") {
				return;
			}
			const before = settled;
			settled = next;
			if (!before) {
				return;
			}
			client
				.invalidateQueries({
					predicate: (query) =>
						live(query) &&
						liveCoversKey(before, query.queryKey) &&
						!liveCoversKey(next, query.queryKey),
					refetchType: refetchType(),
				})
				.catch(ignore);
		},
		stop,
	};
}
