"use client";

import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { MoreSkeleton } from "@/components/site/load-more";

import { QueryError } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { forumNewThreadsKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import { ThreadCard } from "./thread-card";
import type {
	ThreadFeed as Feed,
	FeedPage,
	NewThreadsResponse,
	ThreadListItem,
} from "./types";

/** Legacy auto-refresh every 10 s; now only while the live stream is down. */
const LIVE_INTERVAL_MS = 10_000;

const newestId = (items: ThreadListItem[]) =>
	items.reduce<string | null>(
		(max, t) => (max === null || t.id > max ? t.id : max),
		null
	);

/** The feed's card list: the real threads, or the samples its skeleton is measured from. */
export function ThreadRows({
	threads,
	fresh,
}: {
	threads: ThreadListItem[];
	fresh?: Set<string>;
}) {
	return (
		<div className="overflow-hidden rounded-xl border bg-card">
			{threads.map((thread) => (
				<ThreadCard
					fresh={fresh?.has(thread.id) ?? false}
					key={thread.id}
					thread={thread}
				/>
			))}
		</div>
	);
}

function LiveUpdates({
	feed,
	category,
	initialAfter,
	onNew,
}: {
	feed: "new" | "recent";
	category: string | null;
	initialAfter: string | null;
	onNew: (items: ThreadListItem[]) => void;
}) {
	const [after, setAfter] = useState(initialAfter);
	const { data } = useQuery({
		queryFn: () =>
			api.get<NewThreadsResponse>("/api/forum/threads/new", {
				after: after ?? undefined,
				category,
				feed,
			}),
		queryKey: forumNewThreadsKey(feed, category, after),
		refetchInterval: livePoll(LIVE_INTERVAL_MS),
		refetchIntervalInBackground: false,
	});
	useEffect(() => {
		if (!data) {
			return;
		}
		if (data.items.length > 0) {
			onNew(data.items);
		}
		if (data.latestId && data.latestId !== after) {
			setAfter(data.latestId);
		}
	}, [data, after, onNew]);
	return null;
}

/** Thread list with cursor Load More (15 per page) and optional live polling. */
export function ThreadFeed({
	feed,
	category,
	q,
	initial,
	live,
}: {
	feed: Feed;
	category: string | null;
	q?: string;
	initial: FeedPage;
	live: boolean;
}) {
	const [fresh, setFresh] = useState<ThreadListItem[]>([]);
	const query = useInfiniteQuery({
		getNextPageParam: (last: FeedPage) => last.nextCursor ?? undefined,
		initialData: { pageParams: [null], pages: [initial] },
		initialPageParam: null as string | null,
		queryFn: ({ pageParam }) =>
			api.get<FeedPage>("/api/forum/threads", {
				category,
				cursor: pageParam ?? undefined,
				feed,
				q,
			}),
		queryKey: ["forum", "threads", feed, category, q ?? ""],
		staleTime: 30_000,
	});
	const loaded = query.data.pages.flatMap((p) => p.items);
	const seen = new Set(fresh.map((t) => t.id));
	const items = [...fresh, ...loaded.filter((t) => !seen.has(t.id))];

	const addFresh = (incoming: ThreadListItem[]) =>
		setFresh((prev) => {
			const known = new Set([...prev, ...loaded].map((t) => t.id));
			const added = incoming.filter((t) => !known.has(t.id));
			return added.length > 0 ? [...added, ...prev] : prev;
		});

	if (items.length === 0) {
		return (
			<>
				{live && (feed === "new" || feed === "recent") ? (
					<LiveUpdates
						category={category}
						feed={feed}
						initialAfter={null}
						onNew={addFresh}
					/>
				) : null}
				<Empty className="border border-dashed">
					<EmptyHeader>
						<EmptyTitle>No threads found</EmptyTitle>
						<EmptyDescription>
							{feed === "search"
								? "No results. Try different keywords."
								: "Be the first to start a discussion."}
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			</>
		);
	}

	return (
		<div className="space-y-3">
			{live && (feed === "new" || feed === "recent") ? (
				<LiveUpdates
					category={category}
					feed={feed}
					initialAfter={newestId(loaded)}
					onNew={addFresh}
				/>
			) : null}
			<ThreadRows fresh={seen} threads={items} />
			{query.isFetchNextPageError ? (
				<QueryError
					error={query.error}
					onRetry={() => query.fetchNextPage()}
					title="Could not load more threads"
				/>
			) : null}
			{query.isFetchingNextPage ? (
				<MoreSkeleton label="Loading more threads" />
			) : null}
			{query.hasNextPage && !query.isFetchingNextPage ? (
				<Button
					className="w-full"
					onClick={() => query.fetchNextPage()}
					variant="outline"
				>
					Load more
				</Button>
			) : null}
			{query.hasNextPage ? null : (
				<p className="py-2 text-center text-muted-foreground text-xs">
					No more threads found.
				</p>
			)}
		</div>
	);
}
