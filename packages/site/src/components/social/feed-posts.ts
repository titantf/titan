// The posts of a loaded feed (#789): in what order, each of them once, and
// where asking for newer ones goes on. No React.
import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import type { FeedPage, FeedPost } from "./types";

/** A page as the loaded list keeps it: the first one knows a bit more. */
export interface ListPage extends FeedPage {
	/** What the viewer posted here since the page was read. */
	posted?: string[];
	/** Newer posts are asked for after this row; absent: after the first. */
	readTo?: string;
}

/** Legacy: 25 posts on first load. */
export const FIRST_PAGE = 25;

/**
 * The posts a profile's page comes with: enough for the first screens. The
 * rest of the first page is read as the reader nears their end (#1459), or
 * from "Load more" where the page goes on below them.
 */
export const PROFILE_READ = 10;

/** Only the short read of a profile's page shows so far. */
export const isShortRead = (data: InfiniteData<FeedPage> | undefined) =>
	data?.pages.length === 1 &&
	(data.pages[0]?.items.length ?? 0) <= PROFILE_READ;

/** When the post came up: a reposted one with its repost. */
export const shownAt = (post: FeedPost): string =>
	post.repost?.at ?? post.createdAt;

/**
 * The newest row the list was read up to: newer posts are asked for after this
 * id. Not the viewer's own new post: others may have posted before it.
 */
export const newestOf = (page: ListPage | undefined): string | undefined => {
	const post = page?.items[0];
	return page?.readTo ?? post?.repost?.id ?? post?.id;
};

const onTop = (posts: FeedPost[], items: FeedPost[]): FeedPost[] => {
	const ids = new Set(posts.map((post) => post.id));
	return [...posts, ...items.filter((post) => !ids.has(post.id))];
};

/** The first page with what the viewer just posted on top. */
export const withPosted = (page: ListPage, post: FeedPost): ListPage => ({
	...page,
	items: onTop([post], page.items),
	posted: [...(page.posted ?? []), post.id],
	readTo: newestOf(page),
});

/** The first page with the new posts (`news`) of an `after=` read on top. */
export const withNews = (
	page: ListPage,
	fresh: FeedPage,
	news: FeedPost[]
): ListPage => ({
	...page,
	items: onTop(news, page.items),
	readTo: newestOf(fresh) ?? newestOf(page),
});

/**
 * Every page's posts, less the pinned ones (they are on top). A post that
 * several players reposted, or that was reposted while the list was read, is
 * in more than one page: its first place counts.
 */
export function postsOf(
	data: InfiniteData<FeedPage> | undefined,
	pinned: FeedPost[]
): FeedPost[] {
	const seen = new Set(pinned.map((post) => post.id));
	const posts: FeedPost[] = [];
	for (const post of data?.pages.flatMap((page) => page.items) ?? []) {
		if (!seen.has(post.id)) {
			seen.add(post.id);
			posts.push(post);
		}
	}
	return posts;
}

/** Takes a deleted post out of every loaded feed: Back shows them as they are. */
export const dropPost = (queryClient: QueryClient, id: string) =>
	queryClient.setQueriesData<InfiniteData<FeedPage>>(
		{ queryKey: ["social", "feed"] },
		(feed) =>
			feed?.pages
				? {
						...feed,
						pages: feed.pages.map((page) => ({
							...page,
							items: page.items.filter((post) => post.id !== id),
							pinned: page.pinned?.filter((post) => post.id !== id),
						})),
					}
				: feed
	);

/**
 * New posts to tell the viewer of: their own repost is no news to them, nor is
 * what they `posted` in this list.
 */
export const newsTo = (
	viewerId: string | undefined,
	posts: FeedPost[] = [],
	posted: string[] = []
): FeedPost[] =>
	posts.filter(({ id, repost }) =>
		repost ? repost.by.id !== viewerId : !posted.includes(id)
	);
