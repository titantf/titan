"use client";

import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { SnowCap } from "@/components/seasonal/snow-cap";
import { InfiniteEnd } from "@/components/site/infinite-list";
import { api } from "@/lib/api-client";
import { forumNewThreadsKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import type { SearchQuery } from "./search-options";
import { ThreadCard } from "./thread-card";
import type {
	ThreadFeed as Feed,
	FeedPage,
	NewThreadsResponse,
	ThreadListItem,
} from "./types";

/** Legacy auto-refresh every 10 s; now only while the live stream is down. */
const LIVE_INTERVAL_MS = 10_000;

/** Why a feed is empty; the others ask for a first thread. */
const EMPTY_TEXT: Partial<Record<Feed, string>> = {
	search: "No threads or replies match. Try other words or filters.",
	solved: "Threads with a reply marked as the answer show here.",
};

const newestId = (items: ThreadListItem[]) =>
	items.reduce<string | null>(
		(max, t) => (max === null || t.id > max ? t.id : max),
		null
	);

/** The feed's card list: the real threads, or the samples its skeleton is measured from. */
export function ThreadRows({
	threads,
	fresh,
	search = false,
}: {
	threads: ThreadListItem[];
	fresh?: Set<string>;
	/** Search results: matched replies and the "Archived" mark show. */
	search?: boolean;
}) {
	return (
		<div className="relative overflow-hidden rounded-xl bg-card">
			<SnowCap />
			{threads.map((thread) => (
				<ThreadCard
					fresh={fresh?.has(thread.id) ?? false}
					key={thread.id}
					search={search}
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

/** Endless thread list (15 per page) and optional live polling. */
export function ThreadFeed({
	feed,
	category,
	q,
	search,
	initial,
	live,
}: {
	feed: Feed;
	category: string | null;
	q?: string;
	/** Search feed: date bounds and order (#1234). */
	search?: SearchQuery;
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
				...search,
			}),
		queryKey: [
			"forum",
			"threads",
			feed,
			category,
			q ?? "",
			search?.sort ?? "",
			search?.from ?? "",
			search?.to ?? "",
		],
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
							{EMPTY_TEXT[feed] ?? "Be the first to start a discussion."}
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
			<ThreadRows fresh={seen} search={feed === "search"} threads={items} />
			<InfiniteEnd count={items.length} noun="threads" query={query} />
		</div>
	);
}
