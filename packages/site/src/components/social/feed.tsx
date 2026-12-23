"use client";

import {
	type InfiniteData,
	useInfiniteQuery,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { QueryState } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { socialFreshKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import { HomeFeedBar, PostsBar, RefreshButton } from "./feed-bar";
import { FeedEnd } from "./feed-end";
import { FeedSkeleton } from "./feed-skeleton";
import { TAB_SCOPE } from "./feed-tabs";
import { guildOf } from "./guild-feed";
import { NewsGroup } from "./news/news-group";
import { groupNewsRuns } from "./news/news-logic";
import type { FeedScope, NewsPost } from "./news/types";
import { PendingPosts } from "./pending-posts";
import { PostCard } from "./post-card";
import { PullToRefresh } from "./pull-to-refresh";
import { ThreadCard } from "./thread-card";
import type { FeedPage, FeedPost, ThreadCard as ThreadCardT } from "./types";
import { useFeedTab } from "./use-feed-tab";

/*
 * Only /activity and the home timeline post from the feed (`showComposer`);
 * a profile's Activity tab never does, so the composer and its editor are a
 * chunk of their own that the profile page does not load.
 */
const Composer = dynamic(() => import("./composer").then((m) => m.Composer));

/* Only guild posts get the guild's line (#741), so it is a chunk of its own. */
const GuildPostStrip = dynamic(
	() => import("./guild-post-strip").then((m) => m.GuildPostStrip),
	{ loading: () => <div aria-hidden="true" className="-mb-2 h-9" /> }
);

/* Only a feed with no posts shows it. */
const FeedEmpty = dynamic(
	() => import("./feed-empty").then((m) => m.FeedEmpty),
	{ loading: () => <div aria-hidden="true" className="h-48" /> }
);

/**
 * Legacy: 25 posts on first load, then 30 per page; new posts polled every
 * 10 s (now asked for on each live hint, polled only without the stream).
 */
const FIRST_PAGE = 25;
const NEXT_PAGE = 30;
const POLL_MS = 10_000;

/**
 * For You and Trending keep the order they were opened with: they are not
 * asked for new posts, and are read again after this long or on Refresh.
 */
const RANKED = { refetchOnWindowFocus: false, staleTime: 5 * 60_000 };

const isNewsEntry = (entry: Entry): boolean =>
	entry.kind === "post" && Boolean(entry.post.news);

type Entry =
	| { kind: "post"; at: string; post: FeedPost }
	| { kind: "thread"; at: string; thread: ThreadCardT };

/**
 * Posts + interleaved forum threads, newest first (legacy load_posts.php).
 * A ranked feed has no threads and keeps the server's order.
 */
function mergeEntries(
	posts: FeedPost[],
	threads: ThreadCardT[],
	ranked: boolean
): Entry[] {
	const seen = new Set<string>();
	const list: Entry[] = posts.map((post) => ({
		at: post.createdAt,
		kind: "post",
		post,
	}));
	if (ranked) {
		return list;
	}
	for (const thread of threads) {
		if (!seen.has(thread.id)) {
			seen.add(thread.id);
			list.push({ at: thread.createdAt, kind: "thread", thread });
		}
	}
	return list.sort((a, b) => b.at.localeCompare(a.at));
}

/**
 * The feed's rows. Three or more news posts in a row fold into one group;
 * who asks for News (`unfolded`) gets every post in full.
 */
function FeedRows({
	entries,
	renderPost,
	unfolded,
}: {
	entries: Entry[];
	renderPost: (post: FeedPost) => ReactNode;
	unfolded: boolean;
}) {
	const rows = groupNewsRuns(
		entries,
		isNewsEntry,
		unfolded ? Number.POSITIVE_INFINITY : undefined
	);
	return rows.map((row) => {
		if (row.kind === "group") {
			// Only news posts get here (see isNewsEntry).
			const posts = row.entries.flatMap((e) =>
				e.kind === "post" ? [e.post as NewsPost] : []
			);
			return (
				<NewsGroup
					key={`n${posts[0]?.id}`}
					posts={posts}
					renderPost={renderPost}
				/>
			);
		}
		const { entry } = row;
		return entry.kind === "thread" ? (
			<ThreadCard key={`t${entry.thread.id}`} thread={entry.thread} />
		) : (
			renderPost(entry.post)
		);
	});
}

/** Staff pins of the first page (#811); a profile never shows any. */
const pinsOf = (page: FeedPage | undefined, author?: string): FeedPost[] =>
	author ? [] : (page?.pinned ?? []);

/** Every page's posts, less the pinned ones (they are on top). */
function postsOf(
	data: InfiniteData<FeedPage> | undefined,
	pinned: FeedPost[]
): FeedPost[] {
	const ids = new Set(pinned.map((p) => p.id));
	return (
		data?.pages.flatMap((p) => p.items.filter((x) => !ids.has(x.id))) ?? []
	);
}

/**
 * Activity feed with cursor pagination and `?after=` reads for new posts. The
 * home feed (/ and /activity, with composer) has tabs (`showScope`); the
 * profile Activity tab is one player's posts (`author`).
 */
export function ActivityFeed({
	initial,
	initialScope = "all",
	author,
	showComposer = false,
	showScope = false,
}: {
	initial?: FeedPage;
	/** What `initial` was read with. */
	initialScope?: FeedScope;
	author?: string;
	showComposer?: boolean;
	showScope?: boolean;
}) {
	const queryClient = useQueryClient();
	const home = useFeedTab();
	const scope = showScope ? TAB_SCOPE[home.tab] : "all";
	const ranked = scope === "foryou" || scope === "trending";
	const openRecent = () => home.setTab("recent");
	const key = ["social", "feed", author ?? "all", scope] as const;

	const feed = useInfiniteQuery({
		...(ranked ? RANKED : {}),
		enabled: home.ready || !showScope,
		getNextPageParam: (last: FeedPage) => last.nextCursor ?? undefined,
		initialData:
			initial && scope === initialScope
				? { pageParams: [undefined], pages: [initial] }
				: undefined,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			api.get<FeedPage>("/api/social/feed", {
				author,
				cursor: pageParam,
				limit: pageParam ? NEXT_PAGE : FIRST_PAGE,
				scope,
			}),
		queryKey: key,
	});

	// `initialData` is only set for its own scope, so data can be undefined.
	const data = feed.data as InfiniteData<FeedPage> | undefined;
	const [firstPage] = data?.pages ?? [];
	const newest = firstPage?.items[0]?.id;
	const fresh = useQuery({
		enabled: Boolean(newest) && !ranked,
		queryFn: () =>
			api.get<FeedPage>("/api/social/feed", { after: newest, author, scope }),
		queryKey: socialFreshKey(author ?? "all", scope, newest),
		refetchInterval: livePoll(POLL_MS),
		refetchIntervalInBackground: false,
	});
	const pending = fresh.data?.items ?? [];

	const update = (fn: (items: FeedPost[], pageIndex: number) => FeedPost[]) =>
		queryClient.setQueryData<InfiniteData<FeedPage>>(key, (old) =>
			old
				? {
						...old,
						pages: old.pages.map((p, i) => ({ ...p, items: fn(p.items, i) })),
					}
				: old
		);

	const showPending = () => {
		const ids = new Set(pending.map((p) => p.id));
		update((list, i) =>
			i === 0 ? [...pending, ...list.filter((p) => !ids.has(p.id))] : list
		);
	};

	const drop = (id: string) =>
		queryClient.setQueryData<InfiniteData<FeedPage>>(key, (old) =>
			old
				? {
						...old,
						pages: old.pages.map((p) => ({
							...p,
							items: p.items.filter((x) => x.id !== id),
							pinned: p.pinned?.filter((x) => x.id !== id),
						})),
					}
				: old
		);
	const renderPost = (post: FeedPost) => (
		<PostCard
			key={post.id}
			onDeleted={drop}
			post={post}
			strip={
				guildOf(post) ? <GuildPostStrip onRemoved={drop} post={post} /> : null
			}
		/>
	);

	// Staff pins lead the feed (#811); in the list below they are left out.
	const pinned = pinsOf(firstPage, author);
	const items = postsOf(data, pinned);
	const entries = mergeEntries(
		items,
		data?.pages.flatMap((p) => p.threads ?? []) ?? [],
		ranked
	);
	const refresh = (
		<RefreshButton
			fetching={feed.isFetching}
			onRefresh={() => feed.refetch()}
		/>
	);

	return (
		<div className="relative">
			{showScope ? <PullToRefresh onRefresh={() => feed.refetch()} /> : null}
			{showScope ? (
				<HomeFeedBar home={home}>{refresh}</HomeFeedBar>
			) : (
				<PostsBar>{refresh}</PostsBar>
			)}
			{showComposer ? (
				<Composer
					onPosted={(post) =>
						update((list, i) =>
							i === 0 ? [post, ...list.filter((p) => p.id !== post.id)] : list
						)
					}
				/>
			) : null}
			<PendingPosts
				count={pending.length}
				onShow={showPending}
				sticky={showScope}
			/>
			<QueryState
				empty={
					<FeedEmpty
						onRecent={openRecent}
						profile={Boolean(author)}
						scope={scope}
					/>
				}
				error={data ? null : feed.error}
				errorTitle="Couldn't load posts"
				isEmpty={items.length + pinned.length === 0}
				loading={!(data || feed.error)}
				onRetry={() => feed.refetch()}
				skeleton={<FeedSkeleton />}
			>
				{pinned.map(renderPost)}
				<FeedRows
					entries={entries}
					renderPost={renderPost}
					unfolded={scope === "news"}
				/>
			</QueryState>
			<FeedEnd
				failed={feed.isFetchNextPageError}
				hasMore={feed.hasNextPage}
				hasPosts={items.length > 0}
				loading={feed.isFetchingNextPage}
				// A page already on its way is not asked for twice.
				onMore={() => feed.fetchNextPage({ cancelRefetch: false })}
				onRecent={ranked ? openRecent : undefined}
			/>
		</div>
	);
}
