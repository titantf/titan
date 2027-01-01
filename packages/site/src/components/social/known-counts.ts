/*
 * The live counts (use-live-counts.ts) as they are kept in the query cache, for
 * what the viewer changes: a like and a comment show on them at once.
 * React-free (bun-tested in like-cache.test.ts).
 */
import type { ReactionGroup } from "@hype/contracts/forum";
import type { QueryClient, QueryKey } from "@tanstack/react-query";

import { postCountsKey, replyCountsKey } from "@/lib/live/query-keys";

export interface LiveCounts {
	commentCount: number;
	id: string;
	likeCount: number;
	/** Absent: its author does not allow them (#6345). */
	reactions?: ReactionGroup[];
}

type Ids = readonly (string | null | undefined)[];

/** Both keys of each id: who changes one need not know which one is used. */
export const countKeysOf = (ids: Ids): QueryKey[] =>
	ids.flatMap((id) => (id ? [postCountsKey(id), replyCountsKey(id)] : []));

/**
 * Changes the counts of `ids` that are known. An answer still on its way is
 * older, so it is dropped, also the very first one: it would take the change
 * back off the number the button already shows.
 */
export function changeKnownCounts(
	client: QueryClient,
	ids: Ids,
	change: (old: LiveCounts) => LiveCounts
) {
	for (const queryKey of countKeysOf(ids)) {
		client.cancelQueries({ exact: true, queryKey });
		if (client.getQueryData<LiveCounts | null>(queryKey)) {
			client.setQueryData<LiveCounts | null>(queryKey, (old) =>
				old ? change(old) : old
			);
		}
	}
}
