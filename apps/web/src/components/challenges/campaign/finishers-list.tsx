"use client";

import type { Leaderboard } from "@hype/contracts/challenges";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useInfiniteQuery } from "@tanstack/react-query";

import { Num } from "@/components/core/num";
import { UserChip } from "@/components/core/user-chip";
import { QueryError } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { challengeBoardKey } from "@/lib/live/query-keys";
import { LIVE_PAUSED_META } from "@/lib/live/topics";

import { formatDateTime, formatDuration } from "../utils";

/** "0d 0h 12m 4s" without the empty parts in front. */
const EMPTY_PARTS = /^(0[dhm] )+/;

/** What each board is about, in the words of the page. */
const WORDS = { challenge: "step", set: "campaign" } as const;

/**
 * The players who completed one step (#1740) or a whole campaign (#2020),
 * first one first, inside a sheet. The server leaves everyone else out, so
 * the places, the count and the pages agree.
 */
export function FinishersList({
	id,
	type,
}: {
	id: string;
	type: Leaderboard["type"];
}) {
	const board = useInfiniteQuery({
		getNextPageParam: (last: Leaderboard, pages) => {
			const loaded = pages.reduce((sum, page) => sum + page.rows.length, 0);
			return last.rows.length > 0 && loaded < last.participants
				? pages.length + 1
				: undefined;
		},
		initialPageParam: 1,
		// The list stays as it was opened: rows never move while it is read.
		meta: LIVE_PAUSED_META,
		queryFn: ({ pageParam }) =>
			api.get<Leaderboard>(`/api/challenges/leaderboards/${type}/${id}`, {
				page: pageParam,
			}),
		queryKey: challengeBoardKey(type, id),
	});
	if (board.isPending) {
		return (
			<div className="space-y-2">
				<Skeleton className="h-10" />
				<Skeleton className="h-10" />
				<Skeleton className="h-10" />
			</div>
		);
	}
	if (!board.data) {
		return (
			<QueryError
				error={board.error}
				onRetry={() => board.refetch()}
				title="Couldn't load the leaderboard"
			/>
		);
	}
	const rows = board.data.pages.flatMap((page) => page.rows);
	const total = board.data.pages.at(-1)?.participants ?? 0;
	if (rows.length === 0) {
		return (
			<p className="py-2 text-muted-foreground">
				Nobody has completed this {WORDS[type]} yet.
			</p>
		);
	}
	return (
		<div className="space-y-2">
			<p className="text-muted-foreground text-xs">
				<Num value={total} /> {total === 1 ? "player" : "players"} completed
				this {WORDS[type]}
			</p>
			<ol>
				{rows.map((row) => (
					<li className="flex items-center gap-3 py-1.5" key={row.rank}>
						<span className="w-6 shrink-0 text-right text-muted-foreground tabular-nums">
							<Num value={row.rank} />
						</span>
						<span className="flex min-w-0 flex-1">
							{row.user ? (
								<UserChip user={row.user} />
							) : (
								<span className="text-muted-foreground">Unknown player</span>
							)}
						</span>
						<span className="shrink-0 text-right text-muted-foreground text-xs tabular-nums">
							{row.completedAt
								? formatDateTime(row.completedAt)
								: "Date not recorded"}
							{row.timeTakenSeconds === null ? null : (
								<span className="block">
									in{" "}
									{formatDuration(row.timeTakenSeconds).replace(
										EMPTY_PARTS,
										""
									)}
								</span>
							)}
						</span>
					</li>
				))}
			</ol>
			{board.isFetchNextPageError ? (
				<QueryError
					error={board.error}
					onRetry={() => board.fetchNextPage()}
					title="Couldn't load more players"
				/>
			) : null}
			{board.hasNextPage && !board.isFetchNextPageError ? (
				<Button
					busy={board.isFetchingNextPage}
					onClick={() => board.fetchNextPage()}
					size="sm"
					variant="outline"
				>
					Show more
				</Button>
			) : null}
		</div>
	);
}
