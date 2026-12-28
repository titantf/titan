"use client";

import type { CursorPage, PageResult } from "@hype/contracts/pagination";
import { Button } from "@hype/ui/components/button";
import { goToNew } from "@hype/ui/lib/focus-near";
import { cn } from "@hype/ui/lib/utils";
import { type MouseEvent, type ReactNode, useRef } from "react";

import { BackToTop } from "@/components/site/back-to-top";
import { MoreSkeleton } from "@/components/site/load-more";
import { QueryError } from "@/components/site/query-state";
import {
	type RestorableList,
	useListRestore,
} from "@/components/site/use-list-restore";
import { useMoreByButton } from "@/components/updates/more-by-button";
import { useNearEnd } from "@/components/updates/use-near-end";

/**
 * Endless lists (#873): one behaviour for every long list on the site.
 *
 * - `nextPageParam` reads either paging shape the API sends: a cursor page
 *   (`{ nextCursor }`) or a numbered page (`{ page, pages }`), so a list on
 *   `useInfiniteQuery` passes it as `getNextPageParam` whatever its endpoint.
 * - `uniqueItems` joins the pages, each row once: a row that moved down while
 *   the viewer scrolled (a new listing on top) never shows twice.
 * - `InfiniteEnd` goes under the list: it loads the next page as it nears the
 *   screen, shows skeleton rows while it loads, and says when the list ends.
 *   Its "Load more" stays for keyboards and screen readers, and is a real
 *   link to the next numbered page (`nextHref`) where the page has one, so
 *   it still works before the script runs. Back and Forward come back to the
 *   same rows and the same spot (`useListRestore`).
 * - `MoreByButton` goes around a list with more of the page below it: only
 *   its button loads, or the part below could never be reached.
 * - `BackToTop` appears once the page has been scrolled a long way.
 *
 * Filters and sort stay in the address bar (each list keeps its own URL
 * sync); the page number does not, the list just keeps going.
 */

type AnyPage = Partial<CursorPage<unknown>> & Partial<PageResult<unknown>>;

/** The next page's param (cursor or page number), or undefined at the end. */
export function nextPageParam(last: AnyPage): string | number | undefined {
	if ("nextCursor" in last) {
		return last.nextCursor ?? undefined;
	}
	if (typeof last.page === "number" && typeof last.pages === "number") {
		return last.page < last.pages ? last.page + 1 : undefined;
	}
	return undefined;
}

/** Every page's items in order, each `key` once (the first copy wins). */
export function uniqueItems<T>(
	pages: readonly { items: readonly T[] }[] | undefined,
	key: (item: T) => string | number
): T[] {
	const seen = new Set<string | number>();
	const out: T[] = [];
	for (const page of pages ?? []) {
		for (const item of page.items) {
			const id = key(item);
			if (!seen.has(id)) {
				seen.add(id);
				out.push(item);
			}
		}
	}
	return out;
}

/** The parts of an infinite query the list end needs. */
export interface InfiniteState extends RestorableList {
	error: unknown;
	isFetchNextPageError: boolean;
}

export function InfiniteEnd({
	query,
	count,
	nextHref,
	noun = "items",
	skeletonClassName,
	className,
	restoreId,
	inPanel = false,
	restore = !inPanel,
}: {
	query: InfiniteState;
	/**
	 * Items shown so far, for "That's all 40 items". Without it the end line
	 * only says the list ended, and only after more than one page.
	 */
	count?: number;
	/** The next numbered page as a URL: "Load more" works without script. */
	nextHref?: string;
	/** "Load more {noun}", "No more {noun}". */
	noun?: string;
	/** Sizes each loading skeleton row (default: a row of cards). */
	skeletonClassName?: string;
	className?: string;
	/** Tells two endless lists on one page apart for Back/Forward. */
	restoreId?: string;
	/**
	 * A list inside a dialog, a drawer or a side panel: no back-to-top button
	 * and no Back/Forward restore (the page behind keeps its own).
	 */
	inPanel?: boolean;
	/**
	 * Back/Forward restore (default on outside panels). Off for a short side
	 * list that shares its page with a main list.
	 */
	restore?: boolean;
}) {
	const end = useRef<HTMLDivElement>(null);
	const failed = query.isFetchNextPageError;
	const loading = query.isFetchingNextPage;
	const canLoad = query.hasNextPage && !loading && !failed;
	// A panel scrolls on its own: nothing of the page is below its list.
	const byButton = useMoreByButton() && !inPanel;
	useNearEnd(end, canLoad && !byButton, query.fetchNextPage);
	useListRestore(query, { enabled: restore, id: restoreId ?? noun });
	const more = (event: MouseEvent) => {
		event.preventDefault();
		query.fetchNextPage();
	};
	const pages = query.data?.pages.length ?? 1;
	const ended = !(query.hasNextPage || failed || loading);
	const showEnd = ended && (count === undefined ? pages > 1 : count > 0);
	return (
		<div className={cn("mt-4 space-y-3", className)} ref={end}>
			{loading ? (
				<MoreSkeleton
					className={skeletonClassName}
					label={`Loading more ${noun}`}
				/>
			) : null}
			{failed ? (
				<QueryError
					error={query.error}
					onRetry={() => query.fetchNextPage()}
					title={`Couldn't load more ${noun}`}
				/>
			) : null}
			{query.hasNextPage && !failed && !loading ? (
				<div className="flex justify-center">
					{nextHref ? (
						<Button
							nativeButton={false}
							onClick={more}
							onFocus={goToNew}
							render={<a href={nextHref} />}
							variant="outline"
						>
							Load more {noun}
						</Button>
					) : (
						<Button onClick={more} onFocus={goToNew} variant="outline">
							Load more {noun}
						</Button>
					)}
				</div>
			) : null}
			{showEnd ? (
				<p className="py-2 text-center text-muted-foreground text-xs">
					{endLine(count, noun)}
				</p>
			) : null}
			{inPanel ? null : <BackToTop />}
		</div>
	);
}

function endLine(count: number | undefined, noun: string): ReactNode {
	if (count === undefined) {
		return `No more ${noun}.`;
	}
	return count === 1 ? "That's the only one." : `That's all ${count} ${noun}.`;
}
