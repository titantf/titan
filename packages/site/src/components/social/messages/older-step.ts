// Loading the page above the oldest loaded message (#6672). A conversation is
// also read again on its own, at every live hint, and TanStack Query has one
// read of it at a time: whichever starts last stops the other without an
// error. So a press waits for a running refresh, and asks again when a refresh
// took its place.

/** What the step depends on, of the infinite query of a conversation. */
export interface OlderQuery {
	data?: { pages: readonly unknown[] };
	errorUpdateCount: number;
	fetchStatus: "fetching" | "idle" | "paused";
	hasNextPage: boolean;
	isFetchNextPageError: boolean;
}

/** The query as it was when the viewer asked for older messages. */
export interface Asked {
	errors: number;
	pages: number;
}

const pagesOf = ({ data }: OlderQuery): number => data?.pages.length ?? 0;

export const askedAt = (query: OlderQuery): Asked => ({
	errors: query.errorUpdateCount,
	pages: pagesOf(query),
});

/**
 * What comes next for a press: ask for the page now, wait for the read that
 * runs, or done, because it is there, there is none, or it failed.
 */
export function olderStep(
	asked: Asked,
	query: OlderQuery
): "ask" | "done" | "wait" {
	// An error from before the press stays until the new answer is in.
	const failed =
		query.isFetchNextPageError && query.errorUpdateCount > asked.errors;
	if (failed || !query.hasNextPage || pagesOf(query) > asked.pages) {
		return "done";
	}
	return query.fetchStatus === "idle" ? "ask" : "wait";
}
