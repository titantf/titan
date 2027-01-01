"use client";

/*
 * The likes and comments of a post or a comment, kept up to date while it is
 * on screen (#1567). A live hint says that a count moved (lib/live/topics.ts);
 * the number itself is always read from the server, for everything on screen in
 * one small request, never by loading the feed again.
 */
import { POST_COUNTS_MAX } from "@hype/contracts/social-limits";
import {
	type QueryClient,
	type QueryKey,
	useQuery,
} from "@tanstack/react-query";
import type { RefObject } from "react";

import { useOnScreen } from "@/hooks/use-on-screen";
import { api } from "@/lib/api-client";
import { postCountsKey, replyCountsKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { batchedCounts } from "./counts-batch";
import {
	changeKnownCounts,
	countKeysOf,
	type LiveCounts,
} from "./known-counts";
import type { FeedPost } from "./types";

/** Whose counts. */
export interface CountsOf {
	id: string;
	/** A comment or a guild-only post: the hint does not say which one moved. */
	unnamed?: boolean;
}

export const postCounts = ({
	guild,
	id,
}: Pick<FeedPost, "guild" | "id">): CountsOf => ({
	id,
	unnamed: Boolean(guild?.only),
});

/** A comment on its way to the server has no id there yet. */
const SAVED_ID = /^[a-f\d]{24}$/;

/** Without the live stream, what is on screen is asked for this often. */
const POLL_MS = 30_000;
/** Scrolled back into view sooner than this: the number is still new. */
const FRESH_MS = 10_000;
/** What comes on screen within this time goes out as one request. */
const BATCH_MS = 100;

/** The counts of `id`, or null when the server leaves it out. */
const countsOf = batchedCounts(
	async (ids) => {
		const { items } = await api.get<{ items: LiveCounts[] }>(
			"/api/social/counts",
			{ ids: ids.join(",") }
		);
		return items;
	},
	{ max: POST_COUNTS_MAX, waitMs: BATCH_MS }
);

const countsQuery = (of: CountsOf | undefined) => {
	const id = of?.id ?? "";
	const queryKey: QueryKey = of?.unnamed
		? replyCountsKey(id)
		: postCountsKey(id);
	return { queryFn: () => countsOf(id), queryKey, staleTime: FRESH_MS };
};

/** What the server last said, for a second place that shows the count. */
export const useKnownCounts = (of: CountsOf): LiveCounts | null =>
	useQuery({ ...countsQuery(of), enabled: false }).data ?? null;

/**
 * The counts of `of`, asked for whenever the element that `row` is on comes on
 * screen and at every hint while it stays there. Null until the server has
 * answered: the caller shows the number it was loaded with, then rolls.
 * The viewer's own like is put on them by its button (like-cache.ts).
 */
export function useLiveCounts<T extends Element>(
	of: CountsOf | undefined
): {
	counts: LiveCounts | null;
	row: RefObject<T | null>;
	/** When the server said them (0: not yet). */
	saidAt: number;
} {
	const saved = of !== undefined && SAVED_ID.test(of.id);
	const { onScreen, ref } = useOnScreen<T>(saved);
	const query = useQuery({
		...countsQuery(of),
		enabled: saved && onScreen,
		refetchInterval: livePoll(POLL_MS),
		refetchIntervalInBackground: false,
	});
	return {
		counts: query.data ?? null,
		row: ref,
		saidAt: query.dataUpdatedAt,
	};
}

type Ids = readonly (string | null | undefined)[];

/**
 * The viewer's own comment shows on the counts of `ids` (the post, and the
 * comment it answers) at once, as it does in the list. `readCountsAgain`
 * follows when the server has answered.
 */
export function countOwnComment(client: QueryClient, ids: Ids) {
	changeKnownCounts(client, ids, (old) => ({
		...old,
		commentCount: old.commentCount + 1,
	}));
}

/** A comment under `ids` was saved, refused, approved or removed. */
export function readCountsAgain(client: QueryClient, ids: Ids) {
	for (const queryKey of countKeysOf(ids)) {
		client.invalidateQueries({ queryKey });
	}
}
