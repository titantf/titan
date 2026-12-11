import type { InfiniteData, QueryKey } from "@tanstack/react-query";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useCallback, useState } from "react";

import { apiFetch } from "@/lib/api";
import type { ItemsPage } from "@/lib/cache";
import { flattenPages } from "@/lib/cache";
import { isOfflineWithoutData, readError } from "@/lib/offline";
import { apiKey, infiniteKey } from "@/lib/query-keys";
import type { QueryValue } from "@/lib/request";
import { nextPageParam } from "@/lib/request";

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

/** Spinner state for a pull-to-refresh that runs `fns` together. */
export function usePullToRefresh(...fns: (() => Promise<unknown>)[]) {
	const [refreshing, setRefreshing] = useState(false);
	const refresh = async () => {
		setRefreshing(true);
		try {
			await Promise.all(fns.map((fn) => fn()));
		} finally {
			setRefreshing(false);
		}
	};
	return { refresh, refreshing };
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
): ApiState<T> & { queryKey: QueryKey } {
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
		useCallback(() => refetch({ cancelRefetch: true }), [refetch])
	);
	return {
		data: result.data,
		error: readError(result),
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
}

/**
 * Paged list with "load more" (cursor lists by default; `nextPage` for page
 * numbers). Items of all loaded pages are flattened and de-duplicated by
 * `id`; every page stays in the (persisted) query cache, so a refetch keeps
 * them instead of dropping back to page 1.
 */
export function useInfiniteApi<
	T extends { id: string },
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
	});
	const { refetch } = result;
	const pull = usePullToRefresh(
		useCallback(() => refetch({ cancelRefetch: true }), [refetch])
	);
	return {
		error: readError(result),
		fetchingMore: result.isFetchingNextPage,
		/** First page (headers: totals, summaries). */
		firstPage: result.data?.pages[0],
		hasMore: result.hasNextPage,
		items: flattenPages<T>(result.data),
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
