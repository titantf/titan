/**
 * What the live stream does to the query cache: a hint invalidates its
 * topic's keys, a resync invalidates every live key, and losing the stream
 * refetches the queries it covered (their poll timers still run at the slow
 * safety interval; a fetch re-arms them at the fallback interval). A hidden
 * tab only marks queries stale and refetches them when it is shown again,
 * as polling did (TanStack does not poll hidden tabs).
 */
import type { Query, QueryClient } from "@tanstack/react-query";
import { hashKey } from "@tanstack/react-query";

import type { LiveStreamSink } from "./connection";
import type { LiveState } from "./status-store";
import { isLiveKey, isLivePaused, keysForHint, liveCoversKey } from "./topics";

export interface LiveCacheSync extends LiveStreamSink {
	/** The tab was shown again: fetch what hints marked stale meanwhile. */
	shown: () => void;
}

const ignore = () => undefined;

export function createLiveCacheSync(
	client: QueryClient,
	isHidden: () => boolean
): LiveCacheSync {
	/** The last `open` or `fallback` state (`connecting` changes nothing yet). */
	let settled: LiveState | null = null;
	const refetchType = () => (isHidden() ? "none" : "active");
	const live = (query: Query) =>
		isLiveKey(query.queryKey) && !isLivePaused(query);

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
			client
				.refetchQueries({
					predicate: (query) => live(query) && query.state.isInvalidated,
					type: "active",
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
	};
}
