"use client";

import type { CursorPage } from "@hype/contracts/pagination";
import type { InvoiceRow, SubmissionRow } from "@hype/contracts/support";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { LoadMore } from "@/components/market/use-cursor-list";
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
	noun,
	children,
}: {
	path: string;
	initial: CursorPage<T>;
	empty: ReactNode;
	/** What the list holds: "Couldn't load more {noun}". */
	noun: string;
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
				<LoadMore noun={noun} query={query} />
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
				<p className="rounded-2xl bg-card p-5 text-muted-foreground text-sm">
					{empty}
				</p>
			}
			initial={initial}
			noun={path === "/api/support/reports" ? "reports" : "sponsorships"}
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
				<Empty className="rounded-2xl bg-card">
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
			noun="invoices"
			path="/api/support/startups/invoices"
		>
			{(items) => (
				<InvoiceTable
					hrefFor={(n) => `/servers/sponsored/invoices/${n}`}
					items={items}
				/>
			)}
		</CursorList>
	);
}
