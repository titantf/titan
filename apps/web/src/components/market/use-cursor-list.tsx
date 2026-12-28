"use client";

import {
	type InfiniteData,
	type QueryKey,
	useInfiniteQuery,
} from "@tanstack/react-query";
import { InfiniteEnd } from "@/components/site/infinite-list";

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

/**
 * The end of a `useCursorList` list: endless scroll (#873). The next page
 * loads as it nears the screen; "Load more" stays for keyboards and screen
 * readers; nothing shows on a one-page list.
 */
export function LoadMore({
	noun,
	query,
	inPanel = false,
	restoreId,
}: {
	/** What the list holds: "Couldn't load more {noun}". */
	noun: string;
	query: {
		data?: { pages: readonly unknown[] } | undefined;
		error?: unknown;
		fetchNextPage: () => unknown;
		hasNextPage: boolean;
		isFetchingNextPage: boolean;
		isFetchNextPageError?: boolean;
	};
	/** Inside a dialog or drawer: no back-to-top button. */
	inPanel?: boolean;
	/**
	 * The main list of its page: Back and Forward load the same pages again and
	 * come back to the same spot. The name tells two lists on one page apart.
	 */
	restoreId?: string;
}) {
	return (
		<InfiniteEnd
			className="mt-0"
			inPanel={inPanel}
			noun={noun}
			query={{
				data: query.data,
				error: query.error ?? null,
				fetchNextPage: query.fetchNextPage,
				hasNextPage: query.hasNextPage,
				isFetchingNextPage: query.isFetchingNextPage,
				isFetchNextPageError: query.isFetchNextPageError ?? false,
			}}
			restore={restoreId !== undefined && !inPanel}
			restoreId={restoreId}
		/>
	);
}
