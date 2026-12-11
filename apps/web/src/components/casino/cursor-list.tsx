"use client";

import type { SearchedPage } from "@hype/contracts/pagination";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import type { QueryKey } from "@tanstack/react-query";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { QueryView } from "@/components/site/query-state";
import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";
import { api } from "@/lib/api-client";

const ROW_KEYS = ["a", "b", "c", "d", "e"];

/**
 * Infinite list over a cursor-paginated endpoint (`{ items, nextCursor }`).
 * `initial` (server-rendered first page) is shown while the client query runs.
 * `params` (search, sort, filters) go with every page; put them in
 * `queryKey` too. `first` is the first page as sent (a search's `total`).
 */
export function useCursorList<T>({
	initial,
	limit,
	params,
	path,
	queryKey,
}: {
	initial?: SearchedPage<T> | null;
	limit?: number;
	params?: Record<string, string | undefined>;
	path: string;
	queryKey: QueryKey;
}) {
	const query = useInfiniteQuery({
		getNextPageParam: (last: SearchedPage<T>) => last.nextCursor ?? undefined,
		initialPageParam: undefined as string | undefined,
		placeholderData: initial
			? { pageParams: [undefined], pages: [initial] }
			: undefined,
		queryFn: ({ pageParam }) =>
			api.get<SearchedPage<T>>(path, { ...params, cursor: pageParam, limit }),
		queryKey,
	});
	const pages = query.data?.pages ?? [];
	return { first: pages[0], items: pages.flatMap((p) => p.items), query };
}

/**
 * Loading / error (+ retry) / empty states and a "Load more" button around a
 * `useCursorList` result. With `sample` (layout only, never shown) the
 * loading skeleton is `children` laid out from it; without, five plain rows
 * of `skeletonClassName`.
 */
export function CursorList<T>({
	list,
	emptyTitle,
	emptyDescription,
	emptyState,
	errorTitle,
	label = "Loading the list",
	sample,
	skeletonClassName = "h-12",
	children,
}: {
	list: ReturnType<typeof useCursorList<T>>;
	emptyTitle: string;
	emptyDescription: string;
	/** Replaces the plain empty state (e.g. "no match" while searching). */
	emptyState?: ReactNode;
	errorTitle: string;
	/** Read to screen readers while loading. */
	label?: string;
	/** Made-up rows the loading skeleton is measured from. */
	sample?: T[];
	skeletonClassName?: string;
	children: (items: T[]) => ReactNode;
}) {
	const { items, query } = list;
	const loading = query.isPending && items.length === 0;
	if (loading && !sample) {
		return (
			<LoadingPart className="space-y-2" label={label} loading>
				{ROW_KEYS.map((key) => (
					<div
						className={`rounded-md ${skeletonClassName}`}
						key={key}
						{...SKULLET_BLOCK}
					/>
				))}
			</LoadingPart>
		);
	}
	return (
		<QueryView
			data={items}
			empty={
				emptyState ?? (
					<Empty className="rounded-lg border py-10">
						<EmptyHeader>
							<EmptyTitle>{emptyTitle}</EmptyTitle>
							<EmptyDescription>{emptyDescription}</EmptyDescription>
						</EmptyHeader>
					</Empty>
				)
			}
			error={items.length === 0 ? query.error : null}
			errorTitle={errorTitle}
			isEmpty={(value) => value.length === 0}
			label={label}
			loading={loading}
			onRetry={() => query.refetch()}
			sample={sample ?? items}
		>
			{(value, isSample) => (
				<div className="space-y-3">
					{children(value)}
					{!isSample && (query.hasNextPage || query.isFetchNextPageError) ? (
						<Button
							className="w-full"
							disabled={query.isFetchingNextPage}
							onClick={() => query.fetchNextPage()}
							variant="outline"
						>
							{(() => {
								if (query.isFetchingNextPage) {
									return "Loading…";
								}
								return query.isFetchNextPageError
									? "Couldn't load more. Retry"
									: "Load more";
							})()}
						</Button>
					) : null}
				</div>
			)}
		</QueryView>
	);
}
