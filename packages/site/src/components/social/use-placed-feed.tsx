"use client";

// A feed in order of time that knows where its reader left off (#6991): the
// button back to there, the line under what is new, and the list in two parts
// once they used the button. Any other list goes through as it is.
import type {
	InfiniteData,
	UseInfiniteQueryResult,
} from "@tanstack/react-query";
import { useRef } from "react";

import { CaughtUp, ContinueReading, PostsBetween } from "./continue-reading";
import {
	type Entry,
	hasEnoughNew,
	mergeEntries,
	threadsOf,
	withGap,
	withSeen,
} from "./feed-entries";
import { postsOf, shownAt } from "./feed-posts";
import type { FeedScope } from "./news/types";
import type { FeedPage, FeedPost } from "./types";
import { useFeedJump } from "./use-feed-jump";
import { useFeedPlaces } from "./use-feed-places";

export function usePlacedFeed({
	feed,
	keepMs,
	known,
	listKey,
	loaded,
	on,
	pending,
	posts,
	read,
	scope,
	viewerId,
}: {
	/** The list from the newest posts on. */
	feed: UseInfiniteQueryResult<InfiniteData<FeedPage>>;
	keepMs: number;
	/** Whether someone is signed in is known. */
	known: boolean;
	listKey: readonly string[];
	/** The rows of `feed`. */
	loaded: Entry[];
	on: boolean;
	/** New posts that are not in the list yet. */
	pending: FeedPost[];
	/** What `loaded` was made of. */
	posts: { items: FeedPost[]; pinned: FeedPost[] };
	/** A page from a cursor on, or from a time on. */
	read: (page: { at?: string; cursor?: string }) => Promise<FeedPage>;
	scope: FeedScope;
	viewerId: string | undefined;
}) {
	const section = useRef<HTMLElement>(null);
	const { finish, view, watch } = useFeedPlaces(
		scope,
		known ? (viewerId ?? "") : undefined,
		on
	);
	const jump = useFeedJump({
		feed: section,
		keepMs,
		listKey,
		onArrive: finish,
		read,
		top: feed,
	});

	const { below, from } = jump;
	let entries = loaded;
	if (from) {
		const above = loaded.filter(({ at }) => at > from);
		const shown = posts.items.filter((post) => shownAt(post) > from);
		const rest = mergeEntries(
			postsOf(below?.data, [...posts.pinned, ...shown]),
			threadsOf(below?.data),
			false
		);
		entries = jump.gap ? withGap(above, rest, from) : [...above, ...rest];
	}

	const base = view?.base;
	const leads =
		Boolean(base && !view?.done) &&
		!feed.isPlaceholderData &&
		hasEnoughNew(loaded, {
			more: feed.hasNextPage,
			pending,
			seen: base?.seen ?? "",
			viewerId,
		});

	return {
		button: watch ? (
			<ContinueReading
				going={jump.going}
				onClose={finish}
				onGo={() => base && jump.jump(base.stop)}
				shown={leads}
			/>
		) : null,
		entries: withSeen(entries, base?.seen, viewerId),
		/** The part of the list that goes on at its end. */
		last: below ?? feed,
		/** The button shows. */
		leads,
		marks: {
			gap: (
				<PostsBetween
					failed={feed.isFetchNextPageError}
					key="gap"
					loading={feed.isFetchingNextPage}
					onShow={jump.fill}
				/>
			),
			seen: <CaughtUp key="seen" />,
		},
		refresh: () => {
			jump.reset();
			return feed.refetch();
		},
		/** For the element that holds the rows. */
		section,
		watch,
	};
}
