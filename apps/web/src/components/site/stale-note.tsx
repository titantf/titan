"use client";

import { Button } from "@hype/ui/components/button";

import { RelativeTime } from "@/components/site/relative-time";

/** One missed refresh is no news: the note waits until the data is this old. */
export const STALE_AFTER_MS = 30_000;

/** The parts of a query that {@link StaleNote} looks at. */
export interface RefreshedQuery {
	dataUpdatedAt: number;
	errorUpdatedAt: number;
	isFetching: boolean;
	/** It has data, and the last time it was asked again failed. */
	isRefetchError: boolean;
	refetch: () => unknown;
}

/** The data on the page is old, because loading it again fails. */
export const isStale = (
	query: Pick<
		RefreshedQuery,
		"dataUpdatedAt" | "errorUpdatedAt" | "isRefetchError"
	>
): boolean =>
	query.isRefetchError &&
	query.errorUpdatedAt - query.dataUpdatedAt >= STALE_AFTER_MS;

/**
 * For a page that refreshes itself and keeps its last data when that fails: a
 * line that says so and how old the data is, with a button to try again.
 * Nothing while the data is fresh.
 */
export function StaleNote({
	query,
	what,
}: {
	query: RefreshedQuery;
	/** What is old, as the start of the sentence: "Your progress". */
	what: string;
}) {
	if (!isStale(query)) {
		return null;
	}
	return (
		<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl bg-muted/60 px-4 py-3 text-sm">
			<p role="status">
				{what} could not be refreshed. Last updated{" "}
				<RelativeTime date={query.dataUpdatedAt} />.
			</p>
			<Button
				busy={query.isFetching}
				onClick={() => query.refetch()}
				size="sm"
				variant="outline"
			>
				Try again
			</Button>
		</div>
	);
}
