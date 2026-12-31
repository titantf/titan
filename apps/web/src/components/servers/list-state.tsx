"use client";

import { Button } from "@hype/ui/components/button";
import { Empty, EmptyHeader, EmptyTitle } from "@hype/ui/components/empty";
import type { ReactNode } from "react";
import { MoreSkeleton } from "@/components/site/load-more";

import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";

/** The parts of a TanStack Query result that `ListState` renders. */
export interface ListQuery {
	data?: unknown;
	error: unknown;
	isPending: boolean;
	refetch: () => unknown;
}

/**
 * Loading / error (retry) / empty states for a servers list or table.
 * `inset`: the table runs edge to edge in a card (`px-0`), so the empty and
 * loading states bring their own margin. `rowClassName` sizes the skeleton rows.
 */
export function ListState({
	children,
	emptyTitle,
	errorTitle,
	inset = false,
	isEmpty,
	query,
	rowClassName = "h-10",
	rows = 5,
}: {
	children: ReactNode;
	emptyTitle: string;
	errorTitle: string;
	inset?: boolean;
	isEmpty: boolean;
	query: ListQuery;
	rowClassName?: string;
	rows?: number;
}) {
	return (
		<QueryState
			empty={
				<Empty
					className={
						inset ? "m-4 border border-dashed" : "border border-dashed"
					}
				>
					<EmptyHeader>
						<EmptyTitle>{emptyTitle}</EmptyTitle>
					</EmptyHeader>
				</Empty>
			}
			error={firstLoadError(query)}
			errorTitle={errorTitle}
			isEmpty={isEmpty}
			loading={query.isPending}
			onRetry={() => query.refetch()}
			skeleton={
				<div className={inset ? "space-y-2 p-4" : "space-y-2"}>
					<SkeletonList className={rowClassName} count={rows} />
				</div>
			}
		>
			{children}
		</QueryState>
	);
}

/** "Load more" under a cursor-paged table (nothing on the last page). */
export function ListLoadMore({
	query,
}: {
	query: {
		fetchNextPage: () => unknown;
		hasNextPage: boolean;
		isFetchingNextPage: boolean;
	};
}) {
	if (!query.hasNextPage) {
		return null;
	}
	if (query.isFetchingNextPage) {
		return (
			<div className="border-t p-2">
				<MoreSkeleton className="h-10 rounded-lg" />
			</div>
		);
	}
	return (
		<div className="flex justify-center border-t p-2">
			<Button onClick={() => query.fetchNextPage()} size="sm" variant="ghost">
				Load more
			</Button>
		</div>
	);
}
