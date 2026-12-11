"use client";

import type { CursorPage } from "@hype/contracts/pagination";
import type { InvoiceRow, SubmissionRow } from "@hype/contracts/support";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { QueryState, SkeletonList } from "@/components/site/query-state";
import { api } from "@/lib/api-client";

import { InvoiceTable } from "./invoice-table";
import { SubmissionTable } from "./submission-table";

/**
 * Cursor-paged list (`{ items, nextCursor }`) seeded with the first page the
 * server component already fetched; "Load more" fetches the next pages.
 */
function useCursorList<T>(path: string, initial: CursorPage<T>) {
	const query = useInfiniteQuery({
		getNextPageParam: (last: CursorPage<T>) => last.nextCursor ?? undefined,
		initialData: { pageParams: [undefined], pages: [initial] },
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			api.get<CursorPage<T>>(path, pageParam ? { cursor: pageParam } : {}),
		queryKey: ["support", "cursor", path],
	});
	const items = query.data.pages.flatMap((p) => p.items);
	return { items, query };
}

function CursorList<T>({
	path,
	initial,
	empty,
	children,
}: {
	path: string;
	initial: CursorPage<T>;
	empty: ReactNode;
	children: (items: T[]) => ReactNode;
}) {
	const { items, query } = useCursorList(path, initial);
	return (
		<QueryState
			empty={empty}
			error={query.isFetchNextPageError ? null : query.error}
			isEmpty={items.length === 0}
			loading={query.isPending}
			onRetry={() => query.refetch()}
			skeleton={<SkeletonList className="h-10" count={4} />}
		>
			<div className="space-y-3">
				{children(items)}
				{query.hasNextPage || query.isFetchNextPageError ? (
					<div className="flex items-center justify-center gap-3">
						{query.isFetchNextPageError ? (
							<span className="text-destructive text-sm">
								Couldn't load more.
							</span>
						) : null}
						<Button
							disabled={query.isFetchingNextPage}
							onClick={() => query.fetchNextPage()}
							size="sm"
							variant="outline"
						>
							{query.isFetchNextPageError ? "Retry" : "Load more"}
						</Button>
					</div>
				) : null}
			</div>
		</QueryState>
	);
}

/** "My Reports" / "My Sponsorships" with ticket status, newest first. */
export function SubmissionList({
	path,
	initial,
	empty,
}: {
	path: "/api/support/reports" | "/api/support/sponsorships";
	initial: CursorPage<SubmissionRow>;
	empty: string;
}) {
	return (
		<CursorList
			empty={
				<p className="bg-card text-muted-foreground rounded-2xl p-5 text-sm">
					{empty}
				</p>
			}
			initial={initial}
			path={path}
		>
			{(items) => <SubmissionTable empty={empty} items={items} />}
		</CursorList>
	);
}

/** Billing: own invoices, newest first. */
export function MyInvoiceList({
	initial,
	emptyAction,
}: {
	initial: CursorPage<InvoiceRow>;
	emptyAction: ReactNode;
}) {
	return (
		<CursorList
			empty={
				<Empty className="bg-card rounded-2xl">
					<EmptyHeader>
						<EmptyTitle>No invoices</EmptyTitle>
						<EmptyDescription>
							Invoices appear here once you order a sponsored server.
						</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>{emptyAction}</EmptyContent>
				</Empty>
			}
			initial={initial}
			path="/api/support/startups/invoices"
		>
			{(items) => (
				<InvoiceTable
					hrefFor={(n) => `/startups/invoices/${n}`}
					items={items}
				/>
			)}
		</CursorList>
	);
}
