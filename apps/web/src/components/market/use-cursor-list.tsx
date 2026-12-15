"use client";

import { Button } from "@hype/ui/components/button";
import {
	type InfiniteData,
	type QueryKey,
	useInfiniteQuery,
} from "@tanstack/react-query";
import { MoreSkeleton } from "@/components/site/load-more";

import { api } from "@/lib/api-client";
import type { PolledQuery } from "@/lib/query-policy";

import type { CursorPage } from "./types";

type QueryParams = Record<string, string | number | boolean | null | undefined>;

/**
 * Cursor-paginated market list (`{ items, nextCursor }`). `initial` seeds the
 * first page from server-rendered data; `select` maps each page response
 * (e.g. `{ item, listings, nextCursor }`) to the standard page shape.
 */
export function useCursorList<T, R = CursorPage<T>>({
	queryKey,
	path,
	params,
	initial,
	select = (page) => page as unknown as CursorPage<T>,
	refetchInterval,
}: {
	queryKey: QueryKey;
	path: string;
	params?: QueryParams;
	initial?: R;
	select?: (page: R) => CursorPage<T>;
	/** A number, false, or `livePoll(ms)` for lists live hints refresh. */
	refetchInterval?:
		| number
		| false
		| ((query: PolledQuery<unknown>) => number | false);
}) {
	const query = useInfiniteQuery({
		getNextPageParam: (last: R) => select(last).nextCursor,
		// Seed page 1 from server-rendered data when given.
		...(initial
			? { initialData: { pageParams: [null], pages: [initial] } }
			: {}),
		initialPageParam: null as string | null,
		queryFn: ({ pageParam }) =>
			api.get<R>(path, { ...params, cursor: pageParam }),
		queryKey,
		refetchInterval,
	});
	// Undefined while an unseeded first page loads (the seeded call's type
	// says otherwise).
	const data: InfiniteData<R> | undefined = query.data;
	const pages = data?.pages ?? [];
	const items = pages.flatMap((p) => select(p).items);
	/** The first page as sent (e.g. a search's match count), once loaded. */
	const first: R | undefined = pages[0];
	/** The first page is still loading (no data and no error yet). */
	const pending = data === undefined && !query.isError;
	/** `items` once the first page is in, else undefined (a QueryView's `data`). */
	const loaded = data === undefined ? undefined : items;
	return { first, items, loaded, pending, query };
}

/** "Load more" for a `useCursorList` query (renders nothing on the last page). */
export function LoadMore({
	query,
}: {
	query: {
		hasNextPage: boolean;
		isFetchingNextPage: boolean;
		fetchNextPage: () => unknown;
	};
}) {
	if (!query.hasNextPage) {
		return null;
	}
	if (query.isFetchingNextPage) {
		return <MoreSkeleton />;
	}
	return (
		<Button
			className="w-full"
			onClick={() => query.fetchNextPage()}
			variant="outline"
		>
			Load more
		</Button>
	);
}
