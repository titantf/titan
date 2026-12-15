"use client";

import { Button } from "@hype/ui/components/button";
import { useRef } from "react";

import { QueryError } from "@/components/site/query-state";
import { useNearEnd } from "@/components/updates/use-near-end";

/** The parts of the inventory's infinite query the list end needs. */
interface NextPage {
	error: unknown;
	fetchNextPage: () => unknown;
	hasNextPage: boolean;
	isFetchingNextPage: boolean;
	isFetchNextPageError: boolean;
}

/**
 * The end of the backpack grid: endless scroll. The next page loads as this
 * comes near the screen; the button stays for keyboards and as the fallback.
 * Not after a failed load: the retry waits for a click instead of looping.
 */
export function LoadMoreItems({ query }: { query: NextPage }) {
	const end = useRef<HTMLDivElement>(null);
	const failed = query.isFetchNextPageError;
	useNearEnd(
		end,
		query.hasNextPage && !query.isFetchingNextPage && !failed,
		query.fetchNextPage
	);
	return (
		<div className="mt-6" ref={end}>
			{failed ? (
				<QueryError
					error={query.error}
					onRetry={() => query.fetchNextPage()}
					title="Couldn't load more items"
				/>
			) : null}
			{query.hasNextPage && !failed ? (
				<div className="flex justify-center">
					<Button
						aria-busy={query.isFetchingNextPage || undefined}
						disabled={query.isFetchingNextPage}
						onClick={() => query.fetchNextPage()}
						variant="outline"
					>
						{query.isFetchingNextPage ? "Loading items…" : "Load more"}
					</Button>
				</div>
			) : null}
		</div>
	);
}
