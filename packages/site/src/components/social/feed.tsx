"use client";

import {
	type FeedChoice,
	feedChoiceLines,
	feedChoiceOfKey,
} from "@hype/contracts/feed-kinds";
import {
	type InfiniteData,
	useInfiniteQuery,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import dynamic from "next/dynamic";
import type { ComponentType, ReactNode } from "react";
import { QueryState } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { isLite } from "@/lib/a11y";
import { api } from "@/lib/api-client";
import { socialFreshKey } from "@/lib/live/query-keys";
import { optionalPart } from "@/lib/optional-part";
import { livePoll } from "@/lib/query-policy";

import { HomeFeedBar, RefreshButton } from "./feed-bar";
import { narrowedChoice } from "./feed-choice";
import { FeedEnd } from "./feed-end";
import { useHideInFeed } from "./feed-hide";
import {
	FIRST_PAGE,
	isShortRead,
	newestOf,
	newsTo,
	PROFILE_READ,
	postsOf,
	shownAt,
} from "./feed-posts";
import { FeedSkeleton } from "./feed-skeleton";
import { feedKey, TAB_SCOPE } from "./feed-tabs";
import { guildOf } from "./guild-feed";
import { HideKindProvider } from "./hide-kind";
import { useOwnLikes } from "./like-cache";
import { NewsGroup } from "./news/news-group";
import { groupNewsRuns } from "./news/news-logic";
import type { FeedScope, NewsPost } from "./news/types";
import { PendingPosts } from "./pending-posts";
import { PostCard } from "./post-card";
import { PullToRefresh } from "./pull-to-refresh";
import { ThreadCard } from "./thread-card";
import type { FeedPage, FeedPost, ThreadCard as ThreadCardT } from "./types";
import { useFeedFilter } from "./use-feed-filter";
import { useFeedTab } from "./use-feed-tab";

/*
 * Only /activity and the home timeline post from the feed (`showComposer`);
 * a profile's Activity tab never does, so the composer and its editor are a
 * chunk of their own that the profile page does not load.
 */
const Composer = dynamic(() =>
	import("./box-composer").then((m) => m.BoxComposer)
);

/* Only guild posts get the guild's line (#741), so it is a chunk of its own. */
const GuildPostStrip = dynamic(
	() =>
		optionalPart(import("./guild-post-strip").then((m) => m.GuildPostStrip)),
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
const NEXT_PAGE = 30;
/** The next page in low performance mode (#1646). */
const LITE_NEXT_PAGE = 12;
const nextPage = () => (isLite() ? LITE_NEXT_PAGE : NEXT_PAGE);
/** How many posts to ask for; after a short read, the rest of a first page. */
const pageSize = (cursor: string | undefined, short: boolean) => {
	if (!cursor) {
		return FIRST_PAGE;
	}
	return short ? Math.min(nextPage(), FIRST_PAGE - PROFILE_READ) : nextPage();
};
const POLL_MS = 10_000;

/**
 * For You and Trending keep the order they were opened with: they are not
 * asked for new posts, and are read again after this long or on Refresh.
 */
const RANKED = { refetchOnWindowFocus: false, staleTime: 5 * 60_000 };

/**
 * How long the loaded posts are kept after the viewer left the feed: Back has
 * the same posts, so it comes back to the same place. As long as their likes
 * (like-cache.ts).
 */
const KEEP_MS = 30 * 60_000;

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
		at: shownAt(post),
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

/** The page the server read, when it is of the feed that shows. */
const firstRead = (
	page: FeedPage | undefined,
	same: boolean
): InfiniteData<FeedPage, string | undefined> | undefined =>
	page && same ? { pageParams: [undefined], pages: [page] } : undefined;

/**
 * Activity feed with cursor pagination and `?after=` reads for new posts. The
 * home feed (/ and /activity, with composer) has tabs and a filter
 * (`showScope`, use-feed-filter.ts); the
 * profile Activity tab is one player's posts (`author`), without a bar: the
 * profile's own tabs load it again (use-tab-refresh.ts). `composer` is the
 * website's own box for `showComposer`; the launcher has the plain one.
 */
export function ActivityFeed({
	initial,
	initialFilter = "",
	initialScope = "all",
	author,
	composer: Box = Composer,
	savedFilter,
	showComposer = false,
	showScope = false,
}: {
	initial?: FeedPage;
	/** What `initial` was read with (`feedChoiceKey`). */
	initialFilter?: string;
	/** What `initial` was read with. */
	initialScope?: FeedScope;
	author?: string;
	composer?: ComponentType<{ onPosted: (post: FeedPost) => void }>;
	/** The signed-in player's own filter, when the page read it. */
	savedFilter?: FeedChoice;
	showComposer?: boolean;
	showScope?: boolean;
}) {
	const queryClient = useQueryClient();
	const first = useOwnLikes(initial);
	const home = useFeedTab();
	const scope = showScope ? TAB_SCOPE[home.tab] : "all";
	const ranked = scope === "foryou" || scope === "trending";
	const openRecent = () => home.setTab("recent");
	const filter = useFeedFilter(home, { initial: savedFilter, on: showScope });
	const hideKind = useHideInFeed(scope, filter);
	const key = feedKey(author ?? "all", scope, filter.queryKey);

	const feed = useInfiniteQuery({
		...(ranked ? RANKED : {}),
		enabled: (home.ready && filter.ready) || !showScope,
		gcTime: KEEP_MS,
		getNextPageParam: (last: FeedPage) => last.nextCursor ?? undefined,
		initialData: firstRead(
			first,
			scope === initialScope && filter.queryKey === initialFilter
		),
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			api.get<FeedPage>("/api/social/feed", {
				...filter.query,
				author,
				cursor: pageParam,
				limit: pageSize(
					pageParam,
					Boolean(author) &&
						isShortRead(queryClient.getQueryData<InfiniteData<FeedPage>>(key))
				),
				scope,
			}),
		// Another filter: the posts stay until the new ones are here.
		placeholderData: (shown, query) =>
			query?.queryKey[2] === key[2] && query.queryKey[3] === scope
				? shown
				: undefined,
		queryKey: key,
	});
	const settled = !feed.isPlaceholderData;

	// `initialData` is only set for its own scope, so data can be undefined.
	const data = feed.data as InfiniteData<FeedPage> | undefined;
	const [firstPage] = data?.pages ?? [];
	const newest = newestOf(firstPage);
	const fresh = useQuery({
		enabled: Boolean(newest) && !ranked && settled,
		queryFn: () =>
			api.get<FeedPage>("/api/social/feed", {
				...filter.query,
				after: newest,
				author,
				scope,
			}),
		queryKey: socialFreshKey(author ?? "all", scope, filter.queryKey, newest),
		refetchInterval: livePoll(POLL_MS),
		refetchIntervalInBackground: false,
	});
	const viewerId = useMe().data?.user.id;
	const pending = newsTo(viewerId, fresh.data?.items);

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

	// Players and News are one kind each: nothing would be left.
	const hideable = showScope && narrowedChoice(home.tab) === null;

	return (
		<section aria-label="Posts" className="relative">
			{showScope ? (
				<>
					<PullToRefresh onRefresh={() => feed.refetch()} />
					<HomeFeedBar filter={filter} home={home}>
						<RefreshButton
							fetching={feed.isFetching}
							onRefresh={() => feed.refetch()}
						/>
					</HomeFeedBar>
				</>
			) : null}
			{showComposer ? (
				<Box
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
						filtered={feedChoiceLines(feedChoiceOfKey(filter.queryKey))}
						onRecent={openRecent}
						onReset={filter.reset}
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
				<HideKindProvider value={hideable ? hideKind : null}>
					{pinned.map(renderPost)}
					<FeedRows
						entries={entries}
						renderPost={renderPost}
						unfolded={scope === "news"}
					/>
				</HideKindProvider>
			</QueryState>
			<FeedEnd
				failed={feed.isFetchNextPageError}
				hasMore={feed.hasNextPage && settled}
				hasPosts={items.length > 0}
				loading={feed.isFetchingNextPage}
				// A page already on its way is not asked for twice.
				onMore={() => feed.fetchNextPage({ cancelRefetch: false })}
				onRecent={ranked ? openRecent : undefined}
				short={Boolean(author) && isShortRead(data)}
			/>
		</section>
	);
}
