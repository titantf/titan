"use client";

import {
	type FeedChoice,
	feedChoiceLines,
	feedChoiceOfKey,
} from "@hype/contracts/feed-kinds";
import { MAX_LIMIT } from "@hype/contracts/pagination";
import {
	type InfiniteData,
	useInfiniteQuery,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import dynamic from "next/dynamic";
import type { ComponentType } from "react";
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
import { mergeEntries, threadsOf } from "./feed-entries";
import { useHideInFeed } from "./feed-hide";
import {
	dropPost,
	FIRST_PAGE,
	isShortRead,
	type ListPage,
	newestOf,
	newsTo,
	PROFILE_READ,
	postsOf,
	withNews,
	withPosted,
} from "./feed-posts";
import { FeedRows } from "./feed-rows";
import { FeedSkeleton } from "./feed-skeleton";
import { feedKey, TAB_SCOPE } from "./feed-tabs";
import { guildOf } from "./guild-feed";
import { HideKindProvider } from "./hide-kind";
import { FIRST_SCREEN, feedPlace, LeadPost } from "./lead-post";
import { useOwnLikes } from "./like-cache";
import type { FeedScope } from "./news/types";
import { PendingPosts } from "./pending-posts";
import { PostCard } from "./post-card";
import { PullToRefresh } from "./pull-to-refresh";
import type { FeedPage, FeedPost } from "./types";
import { useFeedFilter } from "./use-feed-filter";
import { isJumped } from "./use-feed-jump";
import { useFeedTab } from "./use-feed-tab";
import { usePlacedFeed } from "./use-placed-feed";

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
/**
 * How many posts to ask for; after a short read, the rest of a first page, and
 * on the way to a place further down, as many as there can be.
 */
const pageSize = (
	cursor: string | undefined,
	short: boolean,
	jumped: boolean
) => {
	if (!cursor) {
		return FIRST_PAGE;
	}
	if (jumped) {
		return MAX_LIMIT;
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
	const viewerId = useMe().data?.user.id;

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
						isShortRead(queryClient.getQueryData<InfiniteData<FeedPage>>(key)),
					isJumped(key)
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
	const data = feed.data as InfiniteData<ListPage> | undefined;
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
	const pending = newsTo(viewerId, fresh.data?.items, firstPage?.posted);

	const updateFirst = (fn: (page: ListPage) => ListPage) =>
		queryClient.setQueryData<InfiniteData<ListPage>>(key, (old) =>
			old
				? { ...old, pages: old.pages.map((p, i) => (i === 0 ? fn(p) : p)) }
				: old
		);

	const showPending = () => {
		const { data: news } = fresh;
		if (news?.nextCursor) {
			// More came in than one answer holds: on top of the list they would
			// leave a gap, so the list is read again.
			feed.refetch();
		} else if (news) {
			updateFirst((page) => withNews(page, news, pending));
		}
	};

	const drop = (id: string) => dropPost(queryClient, id);
	// Staff pins lead the feed (#811); in the list below they are left out.
	const pinned = pinsOf(firstPage, author);
	const items = postsOf(data, pinned);
	const top = [...pinned, ...items].slice(0, FIRST_SCREEN).map((p) => p.id);
	const renderPost = (post: FeedPost) => (
		<LeadPost key={post.id} value={feedPlace(top.indexOf(post.id))}>
			<PostCard
				post={post}
				strip={
					guildOf(post) ? <GuildPostStrip onRemoved={drop} post={post} /> : null
				}
			/>
		</LeadPost>
	);

	// Where the reader left off (#6991).
	const placed = usePlacedFeed({
		feed,
		keepMs: KEEP_MS,
		known: home.ready,
		listKey: key,
		loaded: mergeEntries(items, threadsOf(data), ranked),
		on: showScope,
		pending,
		posts: { items, pinned },
		read: (page) =>
			api.get<FeedPage>("/api/social/feed", {
				...filter.query,
				...page,
				limit: nextPage(),
				scope,
			}),
		scope,
		viewerId,
	});
	const { entries, last: end } = placed;

	// Players and News are one kind each: nothing would be left.
	const hideable = showScope && narrowedChoice(home.tab) === null;

	return (
		<section aria-label="Posts" className="relative" ref={placed.section}>
			{showScope ? (
				<>
					<PullToRefresh onRefresh={placed.refresh} />
					<HomeFeedBar filter={filter} home={home}>
						<RefreshButton
							fetching={feed.isFetching}
							onRefresh={placed.refresh}
						/>
					</HomeFeedBar>
				</>
			) : null}
			{showComposer ? (
				<Box
					onPosted={(post) => updateFirst((page) => withPosted(page, post))}
				/>
			) : null}
			{placed.button}
			<PendingPosts
				// One way at a time: first back to where the reader left off.
				count={placed.leads ? 0 : pending.length}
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
				isEmpty={entries.length + pinned.length === 0}
				loading={!(data || feed.error)}
				onRetry={() => feed.refetch()}
				skeleton={<FeedSkeleton />}
			>
				<HideKindProvider value={hideable ? hideKind : null}>
					{pinned.map(renderPost)}
					<FeedRows
						entries={entries}
						marks={placed.marks}
						renderPost={renderPost}
						unfolded={scope === "news"}
						viewerId={viewerId}
						watch={placed.watch}
					/>
				</HideKindProvider>
			</QueryState>
			<FeedEnd
				failed={end.isFetchNextPageError}
				hasMore={end.hasNextPage && settled}
				hasPosts={entries.length > 0}
				loading={end.isFetchingNextPage}
				// A page already on its way is not asked for twice.
				onMore={() => end.fetchNextPage({ cancelRefetch: false })}
				onRecent={ranked ? openRecent : undefined}
			/>
		</section>
	);
}
