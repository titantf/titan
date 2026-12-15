"use client";

import type { CursorPage } from "@hype/contracts/pagination";
import type { RewardTicketEntry } from "@hype/contracts/reward-tickets";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { QueryState, SkeletonList } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { formatNumberFull } from "@/lib/format";

/** Query key of a ticket ledger (`api` is the entries endpoint). */
export const ticketEntriesKey = (path: string) =>
	["tickets", "entries", path] as const;

function signed(n: number): string {
	if (n > 0) {
		return `+${formatNumberFull(n)}`;
	}
	return n < 0 ? `−${formatNumberFull(-n)}` : "0";
}

function EntryRow({ entry }: { entry: RewardTicketEntry }) {
	return (
		<li className="flex items-start justify-between gap-3 py-3">
			<div className="min-w-0">
				<p className="font-medium">{entry.text}</p>
				{entry.note ? (
					<p className="break-words text-muted-foreground text-sm">
						{entry.note}
					</p>
				) : null}
				{entry.shortfall > 0 ? (
					<p className="text-muted-foreground text-sm">
						{formatNumberFull(entry.shortfall)} already spent, not taken back.
					</p>
				) : null}
				<RelativeTime
					className="text-muted-foreground text-xs"
					date={entry.createdAt}
					withTitle
				/>
			</div>
			<div className="shrink-0 text-right tabular-nums">
				<p
					className={cn(
						"font-semibold",
						entry.delta > 0 && "text-success",
						entry.delta < 0 && "text-destructive"
					)}
				>
					{signed(entry.delta)}
				</p>
				<p className="text-muted-foreground text-xs">
					Balance {formatNumberFull(entry.balanceAfter)}
				</p>
			</div>
		</li>
	);
}

/**
 * A reward ticket ledger, newest first, 25 at a time: the player's own
 * (/gems/tickets) and the staff view of a player (admin user page).
 */
export function TicketEntries({
	path,
	empty,
}: {
	/** The entries endpoint (`…/tickets/entries`). */
	path: string;
	empty: ReactNode;
}) {
	const query = useInfiniteQuery({
		getNextPageParam: (last: CursorPage<RewardTicketEntry>) =>
			last.nextCursor ?? undefined,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			api.get<CursorPage<RewardTicketEntry>>(
				path,
				pageParam ? { cursor: pageParam, limit: 25 } : { limit: 25 }
			),
		queryKey: ticketEntriesKey(path),
	});
	const items = query.data?.pages.flatMap((p) => p.items) ?? [];
	return (
		<QueryState
			empty={empty}
			error={query.isFetchNextPageError ? null : query.error}
			errorTitle="Couldn't load the ticket history"
			isEmpty={items.length === 0}
			loading={query.isPending}
			onRetry={() => query.refetch()}
			skeleton={<SkeletonList className="h-14" count={3} />}
		>
			<ul aria-label="Ticket history" className="divide-y divide-border">
				{items.map((entry) => (
					<EntryRow entry={entry} key={entry.id} />
				))}
			</ul>
			{query.hasNextPage || query.isFetchNextPageError ? (
				<div className="flex items-center justify-center gap-3 pt-3">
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
		</QueryState>
	);
}
