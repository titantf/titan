"use client";

import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";
import { cn } from "@hype/ui/lib/utils";
import {
	type InfiniteData,
	useInfiniteQuery,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { RefreshCwIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { SpinSettle } from "@/components/core/micro/spin-settle";
import { MoreSkeleton } from "@/components/site/load-more";
import { QueryState } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { socialFreshKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import { FeedSkeleton } from "./feed-skeleton";
import { useViewerSteamId } from "./follow-queries";
import { NewsEmpty, NewsGroup } from "./news/news-group";
import { groupNewsRuns } from "./news/news-logic";
import type { FeedScope, NewsPost } from "./news/types";
import { PendingPosts } from "./pending-posts";
import { PostCard } from "./post-card";
import { PullToRefresh } from "./pull-to-refresh";
import { ThreadCard } from "./thread-card";
import type { FeedPage, FeedPost, ThreadCard as ThreadCardT } from "./types";

/*
 * Only /activity and the home timeline post from the feed (`showComposer`);
 * a profile's Activity tab never does, so the composer and its editor are a
 * chunk of their own that the profile page does not load.
 */
const Composer = dynamic(() => import("./composer").then((m) => m.Composer));

/**
 * Legacy: 25 posts on first load, then 30 per page; new posts polled every
 * 10 s (now asked for on each live hint, polled only without the stream).
 */
const FIRST_PAGE = 25;
const NEXT_PAGE = 30;
const POLL_MS = 10_000;

type Scope = FeedScope;

const SCOPES: { label: string; value: Scope }[] = [
	{ label: "Everything", value: "all" },
	{ label: "Posts only", value: "users" },
];

/** With news bots: what players wrote, or what the bots brought in. */
const NEWS_SCOPES: { label: string; value: Scope }[] = [
	{ label: "Everything", value: "all" },
	{ label: "Players", value: "users" },
	{ label: "News", value: "news" },
];

/** Signed in only: posts by you and the players you follow (like X). */
const FOLLOWING_SCOPE: { label: string; value: Scope } = {
	label: "Following",
	value: "following",
};

/** The tabs of the feed: Following comes second, for signed-in viewers. */
function feedScopes(news: boolean, signedIn: boolean) {
	const [first, ...rest] = news ? NEWS_SCOPES : SCOPES;
	if (!(first && signedIn)) {
		return news ? NEWS_SCOPES : SCOPES;
	}
	return [first, FOLLOWING_SCOPE, ...rest];
}

const isNewsEntry = (entry: Entry): boolean =>
	entry.kind === "post" && Boolean(entry.post.news);

type Entry =
	| { kind: "post"; at: string; post: FeedPost }
	| { kind: "thread"; at: string; thread: ThreadCardT };

/** Posts + interleaved forum threads, newest first (legacy load_posts.php). */
function mergeEntries(posts: FeedPost[], threads: ThreadCardT[]): Entry[] {
	const seen = new Set<string>();
	const list: Entry[] = posts.map((post) => ({
		at: post.createdAt,
		kind: "post",
		post,
	}));
	for (const thread of threads) {
		if (!seen.has(thread.id)) {
			seen.add(thread.id);
			list.push({ at: thread.createdAt, kind: "thread", thread });
		}
	}
	return list.sort((a, b) => b.at.localeCompare(a.at));
}

function FeedEmpty({ profile }: { profile: boolean }) {
	return (
		<Empty>
			<EmptyHeader>
				<EmptyTitle>No posts found</EmptyTitle>
				<EmptyDescription>
					{profile
						? "This player has not posted yet."
						: "Be the first to post something."}
				</EmptyDescription>
			</EmptyHeader>
		</Empty>
	);
}

function FollowingEmpty() {
	return (
		<Empty>
			<EmptyHeader>
				<EmptyTitle>Nothing here yet</EmptyTitle>
				<EmptyDescription>
					Posts by the players you follow show up here. Open a player's profile
					and press Follow, or{" "}
					<Link className="underline" href={"/profiles" as Route}>
						find players
					</Link>
					.
				</EmptyDescription>
			</EmptyHeader>
		</Empty>
	);
}

function emptyFor(scope: Scope, profile: boolean): ReactNode {
	if (scope === "news") {
		return <NewsEmpty />;
	}
	if (scope === "following" && !profile) {
		return <FollowingEmpty />;
	}
	return <FeedEmpty profile={profile} />;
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

function ScopeToggle({
	scopes,
	value,
	onChange,
}: {
	scopes: { label: string; value: Scope }[];
	value: Scope;
	onChange: (scope: Scope) => void;
}) {
	return (
		// Line tabs, the same as the profile's: the chosen scope is underlined.
		<Tabs
			className="min-w-0 flex-1"
			onValueChange={(next) => onChange(next as Scope)}
			value={value}
		>
			<TabsList
				aria-label="Show in the feed"
				className="w-full group-data-horizontal/tabs:h-11"
				data-quiet-tabs=""
				variant="line"
			>
				{scopes.map((scope) => (
					<TabsTrigger
						className="text-[15px] data-active:font-bold"
						key={scope.value}
						value={scope.value}
					>
						{scope.label}
					</TabsTrigger>
				))}
			</TabsList>
		</Tabs>
	);
}

/** The scope toggle (or the "Posts" heading) and the refresh button. */
function FeedBar({
	showScope,
	scopes,
	scope,
	onScope,
	fetching,
	onRefresh,
}: {
	showScope: boolean;
	/** The tabs to offer (feedScopes). */
	scopes: { label: string; value: Scope }[];
	scope: Scope;
	onScope: (scope: Scope) => void;
	fetching: boolean;
	onRefresh: () => void;
}) {
	// Sticky at the top of the window: no bar sits above it.
	return (
		<div
			className={cn(
				"flex items-center gap-1 py-2 pr-2 pl-4",
				showScope && "sticky top-0 z-10 bg-background/85 backdrop-blur"
			)}
		>
			{showScope ? (
				<ScopeToggle onChange={onScope} scopes={scopes} value={scope} />
			) : (
				<span className="flex h-11 flex-1 items-center font-bold text-[15px]">
					Posts
				</span>
			)}
			<Button
				aria-busy={fetching}
				aria-label="Refresh"
				className="rounded-full"
				// Not disabled while loading, so the turning icon isn't dimmed.
				onClick={() => {
					if (!fetching) {
						onRefresh();
					}
				}}
				size="icon"
				variant="ghost"
			>
				<SpinSettle className="size-4" spinning={fetching}>
					<RefreshCwIcon />
				</SpinSettle>
			</Button>
		</div>
	);
}

/** Load more, or the note that the oldest post is shown. */
function FeedEnd({
	hasMore,
	hasPosts,
	loading,
	onMore,
}: {
	hasMore: boolean;
	hasPosts: boolean;
	loading: boolean;
	onMore: () => void;
}) {
	return (
		<>
			{hasMore && loading ? (
				<div className="px-4 py-5">
					<MoreSkeleton
						className="h-24 rounded-xl"
						label="Loading more posts"
					/>
				</div>
			) : null}
			{hasMore && !loading ? (
				<div className="flex justify-center px-4 py-5">
					<Button
						className="rounded-full px-5"
						onClick={onMore}
						size="lg"
						variant="outline"
					>
						Load more
					</Button>
				</div>
			) : null}
			{hasPosts && !hasMore ? (
				<p className="py-8 text-center text-muted-foreground text-sm">
					You reached the first post.
				</p>
			) : null}
		</>
	);
}

/**
 * Activity feed with cursor pagination and `?after=` reads for new posts. Used by
 * /activity (with composer) and the profile Activity tab (`author`).
 */
export function ActivityFeed({
	initial,
	author,
	showComposer = false,
	showScope = false,
	newsScope = false,
}: {
	initial?: FeedPage;
	author?: string;
	showComposer?: boolean;
	showScope?: boolean;
	/** Offer the News scope. Off until the feed API knows `scope=news`. */
	newsScope?: boolean;
}) {
	const queryClient = useQueryClient();
	const scopes = feedScopes(newsScope, Boolean(useViewerSteamId()));
	const [chosen, setScope] = useState<Scope>("all");
	// After signing out the Following tab is gone: fall back to Everything.
	const scope = scopes.some((s) => s.value === chosen) ? chosen : "all";
	const key = ["social", "feed", author ?? "all", scope] as const;

	const feed = useInfiniteQuery({
		getNextPageParam: (last: FeedPage) => last.nextCursor ?? undefined,
		initialData:
			initial && scope === "all"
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

	// `initialData` is only set for the default scope, so data can be undefined.
	const data = feed.data as InfiniteData<FeedPage> | undefined;
	const [firstPage] = data?.pages ?? [];
	const newest = firstPage?.items[0]?.id;
	const fresh = useQuery({
		enabled: Boolean(newest),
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

	const renderPost = (post: FeedPost) => (
		<PostCard
			key={post.id}
			onDeleted={(id) => update((list) => list.filter((p) => p.id !== id))}
			post={post}
		/>
	);

	const items = data?.pages.flatMap((p) => p.items) ?? [];
	const entries = mergeEntries(
		items,
		data?.pages.flatMap((p) => p.threads ?? []) ?? []
	);

	return (
		<div className="relative">
			{showScope ? <PullToRefresh onRefresh={() => feed.refetch()} /> : null}
			<FeedBar
				fetching={feed.isFetching}
				onRefresh={() => feed.refetch()}
				onScope={setScope}
				scope={scope}
				scopes={scopes}
				showScope={showScope}
			/>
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
				empty={emptyFor(scope, Boolean(author))}
				error={data ? null : feed.error}
				errorTitle="Couldn't load the activity feed"
				isEmpty={items.length === 0}
				loading={!(data || feed.error)}
				onRetry={() => feed.refetch()}
				skeleton={<FeedSkeleton />}
			>
				<FeedRows
					entries={entries}
					renderPost={renderPost}
					unfolded={scope === "news"}
				/>
			</QueryState>
			<FeedEnd
				hasMore={feed.hasNextPage}
				hasPosts={items.length > 0}
				loading={feed.isFetchingNextPage}
				onMore={() => feed.fetchNextPage()}
			/>
		</div>
	);
}
