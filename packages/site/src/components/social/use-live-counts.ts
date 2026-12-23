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
	useQueryClient,
} from "@tanstack/react-query";
import { type RefObject, useCallback } from "react";

import { useOnScreen } from "@/hooks/use-on-screen";
import { api } from "@/lib/api-client";
import { postCountsKey, replyCountsKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import type { FeedPost } from "./types";

export interface LiveCounts {
	commentCount: number;
	id: string;
	likeCount: number;
}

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

interface Batch {
	answer: Promise<Map<string, LiveCounts>>;
	ids: Set<string>;
}

let open: Batch | null = null;

async function readBatch(ids: Set<string>): Promise<Map<string, LiveCounts>> {
	await new Promise((done) => {
		setTimeout(done, BATCH_MS);
	});
	if (open?.ids === ids) {
		open = null;
	}
	const { items } = await api.get<{ items: LiveCounts[] }>(
		"/api/social/counts",
		{ ids: [...ids].join(",") }
	);
	return new Map(items.map((item) => [item.id, item]));
}

/** The counts of `id`, or null when the server leaves it out. */
async function countsOf(id: string): Promise<LiveCounts | null> {
	if (!open || open.ids.size >= POST_COUNTS_MAX) {
		const ids = new Set<string>();
		open = { answer: readBatch(ids), ids };
	}
	open.ids.add(id);
	const answer = await open.answer;
	return answer.get(id) ?? null;
}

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
 * `liked` takes the server's count after the viewer's own like.
 */
export function useLiveCounts<T extends Element>(
	of: CountsOf | undefined
): {
	counts: LiveCounts | null;
	liked: (likeCount: number) => void;
	row: RefObject<T | null>;
} {
	const client = useQueryClient();
	const saved = of !== undefined && SAVED_ID.test(of.id);
	const { onScreen, ref } = useOnScreen<T>(saved);
	const query = useQuery({
		...countsQuery(of),
		enabled: saved && onScreen,
		refetchInterval: livePoll(POLL_MS),
		refetchIntervalInBackground: false,
	});
	const id = of?.id;
	const unnamed = of?.unnamed;
	const liked = useCallback(
		(likeCount: number) => {
			if (id) {
				put(client, countsQuery({ id, unnamed }).queryKey, (old) => ({
					...old,
					likeCount,
				}));
			}
		},
		[client, id, unnamed]
	);
	return { counts: query.data ?? null, liked, row: ref };
}

/** Changes known counts; an answer still on its way is older, so it is dropped. */
function put(
	client: QueryClient,
	queryKey: QueryKey,
	change: (old: LiveCounts) => LiveCounts
) {
	if (client.getQueryData<LiveCounts | null>(queryKey)) {
		client.cancelQueries({ exact: true, queryKey });
		client.setQueryData<LiveCounts | null>(queryKey, (old) =>
			old ? change(old) : old
		);
	}
}

type Ids = readonly (string | null | undefined)[];

/** Both keys of each id: who writes a comment need not know which one is used. */
const keysOf = (ids: Ids): QueryKey[] =>
	ids.flatMap((id) => (id ? [postCountsKey(id), replyCountsKey(id)] : []));

/**
 * The viewer's own comment shows on the counts of `ids` (the post, and the
 * comment it answers) at once, as it does in the list. `readCountsAgain`
 * follows when the server has answered.
 */
export function countOwnComment(client: QueryClient, ids: Ids) {
	for (const key of keysOf(ids)) {
		put(client, key, (old) => ({
			...old,
			commentCount: old.commentCount + 1,
		}));
	}
}

/** A comment under `ids` was saved, refused, approved or removed. */
export function readCountsAgain(client: QueryClient, ids: Ids) {
	for (const queryKey of keysOf(ids)) {
		client.invalidateQueries({ queryKey });
	}
}
