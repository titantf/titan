import {
	type InfiniteData,
	type QueryKey,
	useInfiniteQuery,
	useQuery,
} from "@tanstack/react-query";
import { useCallback, useState } from "react";

import { useOnline } from "@/components/offline-banner";
import { apiFetch } from "@/lib/api";
import {
	flattenPages,
	type ItemsPage,
	type ListRow,
	refreshUnlessSkipped,
} from "@/lib/cache";
import { isOfflineWithoutData, readError } from "@/lib/offline";
import { apiKey, infiniteKey } from "@/lib/query-keys";
import { nextPageParam, type QueryValue } from "@/lib/request";

export interface ApiState<T> {
	data: T | undefined;
	/**
	 * Only set while there is nothing (cached) to show — an `OfflineError`
	 * while the first load waits for the network (see `offline`).
	 */
	error: Error | null;
	/** True on the first load without cached data. */
	loading: boolean;
	/** Offline with nothing cached: the read resumes on reconnect. */
	offline: boolean;
	refresh: () => Promise<void>;
	/** Pull-to-refresh spinner (manual refreshes only). */
	refreshing: boolean;
}

/**
 * Spinner state for a pull-to-refresh that runs `fns` together. No spinner
 * while offline: a read then waits for the connection, however long that is
 * (the offline banner says so), and goes on by itself.
 */
export function usePullToRefresh(...fns: (() => Promise<unknown>)[]) {
	const online = useOnline();
	const [refreshing, setRefreshing] = useState(false);
	const refresh = async () => {
		setRefreshing(true);
		try {
			await Promise.all(fns.map((fn) => fn()));
		} finally {
			setRefreshing(false);
		}
	};
	return { refresh, refreshing: refreshing && online };
}

export interface UseApiOptions {
	/** Poll interval in ms (`false`: none); pass `useLiveRefresh(ms)` for live screens. */
	refetchInterval?: number | false;
	staleTime?: number;
	/** False: stop listening (and refetching) while the screen is not focused; see `useLiveRefresh`. */
	subscribed?: boolean;
}

/**
 * GET `path` through TanStack Query (persisted offline cache, retries,
 * refetch on focus / reconnect). Pass `null` to skip (e.g. signed out).
 */
export function useApi<T>(
	path: string | null,
	query?: Record<string, QueryValue>,
	options: UseApiOptions = {}
): ApiState<T> & {
	/** Why the last read failed, also while an older answer is still shown. */
	failure: Error | null;
	queryKey: QueryKey;
} {
	const queryKey = apiKey(path ?? "", query);
	const result = useQuery({
		enabled: path !== null,
		queryFn: ({ signal }) => apiFetch<T>(path ?? "", { query, signal }),
		queryKey,
		refetchInterval: options.refetchInterval,
		staleTime: options.staleTime,
		subscribed: options.subscribed,
	});
	const { refetch } = result;
	const pull = usePullToRefresh(
		useCallback(
			() => refreshUnlessSkipped(path, () => refetch({ cancelRefetch: true })),
			[path, refetch]
		)
	);
	return {
		data: path === null ? undefined : result.data,
		error: readError(result),
		failure: result.error,
		loading: path !== null && result.isLoading,
		offline: isOfflineWithoutData(result),
		queryKey,
		refresh: pull.refresh,
		refreshing: pull.refreshing,
	};
}

/** Query values that request the next page (`{ cursor }`, `{ page }`), or null on the last. */
export type NextPage<P> = (page: P) => Record<string, QueryValue> | null;

export interface UseInfiniteApiOptions<P> {
	/**
	 * Next page from the last one. Default: `{ cursor: nextCursor }`, also
	 * accepting the older `{ page, hasMore }` feeds (`nextPageParam`).
	 */
	nextPage?: NextPage<P>;
	/** False: stop listening (and refetching) while the screen is not focused. */
	subscribed?: boolean;
}

/**
 * Paged list with "load more" (cursor lists by default; `nextPage` for page
 * numbers). Items of all loaded pages are flattened and de-duplicated by
 * `id` (or that of their item); every page stays in the (persisted) query cache, so a refetch keeps
 * them instead of dropping back to page 1.
 */
export function useInfiniteApi<
	T extends ListRow,
	P extends { items: T[] } = ItemsPage<T>,
>(
	path: string | null,
	query?: Record<string, QueryValue>,
	options: UseInfiniteApiOptions<P> = {}
) {
	const queryKey = infiniteKey(path ?? "", query);
	const nextPage =
		options.nextPage ??
		((page: P) => nextPageParam(page as Parameters<typeof nextPageParam>[0]));
	const result = useInfiniteQuery<
		P,
		Error,
		InfiniteData<P>,
		QueryKey,
		Record<string, QueryValue> | null
	>({
		enabled: path !== null,
		getNextPageParam: (page) => nextPage(page),
		initialPageParam: null,
		queryFn: ({ pageParam, signal }) =>
			apiFetch<P>(path ?? "", {
				// A cache persisted before page params were objects held the cursor.
				query:
					typeof pageParam === "string"
						? { ...query, cursor: pageParam }
						: { ...query, ...pageParam },
				signal,
			}),
		queryKey,
		subscribed: options.subscribed,
	});
	const { refetch } = result;
	const pull = usePullToRefresh(
		useCallback(
			() => refreshUnlessSkipped(path, () => refetch({ cancelRefetch: true })),
			[path, refetch]
		)
	);
	return {
		error: readError(result),
		fetchingMore: result.isFetchingNextPage,
		/** First page (headers: totals, summaries). */
		firstPage: path === null ? undefined : result.data?.pages[0],
		hasMore: result.hasNextPage,
		items: flattenPages<T>(path === null ? undefined : result.data),
		loadMore: () => {
			if (result.hasNextPage && !result.isFetchingNextPage) {
				result.fetchNextPage().catch(() => undefined);
			}
		},
		loading: path !== null && result.isLoading,
		offline: isOfflineWithoutData(result),
		queryKey,
		refresh: pull.refresh,
		refreshing: pull.refreshing,
	};
}
