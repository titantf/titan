"use client";

// The Bookmarks list. Signed in it is the account's own list from the board;
// signed out it is read trade by trade from the ids this browser keeps. A
// bookmarked trade that is gone stays as one line until it is removed.

import type { CursorPage } from "@hype/contracts/pagination";
import type { Bookmark, Listing } from "@hype/contracts/tf2-trading";
import { Button } from "@hype/ui/components/button";
import {
	useInfiniteQuery,
	useQueries,
	useQueryClient,
} from "@tanstack/react-query";

import { LoadMore } from "@/components/market/use-cursor-list";
import { QueryError } from "@/components/site/query-state";
import { SkeletonOf } from "@/components/site/skullet";
import { getTrade, listBookmarks } from "@/lib/tf2/trading";

import { failedTitle, type Kept, keptBookmarks } from "./kept-bookmarks";
import { SAMPLE_TRADES } from "./outpost-sample";
import { TradeRow } from "./trade-row";
import {
	BOOKMARK_IDS_KEY,
	BOOKMARKS_KEY,
	type Bookmarks,
} from "./use-bookmarks";
import { rowsOf, tradeKey } from "./use-trades";

const isListing = (post: Bookmark["post"]): post is Listing =>
	post !== null && "haves" in post;

function Gone({ onRemove }: { onRemove: () => void }) {
	return (
		<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-card px-3 py-2.5 text-muted-foreground text-sm sm:px-4">
			This trade is gone.
			<Button onClick={onRemove} size="sm" variant="secondary">
				Remove bookmark
			</Button>
		</div>
	);
}

const SAMPLE_KEPT: readonly Kept[] = SAMPLE_TRADES.map((listing) => ({
	id: listing.id,
	listing,
}));

/** The bookmarked trades, or their skeleton while `kept` is null. */
function KeptRows({
	bookmarks,
	kept,
	meId,
}: {
	bookmarks: Bookmarks;
	kept: readonly Kept[] | null;
	meId: string | null;
}) {
	return (
		<SkeletonOf data={kept} label="Loading bookmarks" sample={SAMPLE_KEPT}>
			{(rows) => (
				<ul className="space-y-3">
					{rows.map(({ id, listing }) => (
						<li key={id}>
							{listing ? (
								<TradeRow bookmarks={bookmarks} listing={listing} meId={meId} />
							) : (
								<Gone onRemove={() => bookmarks.toggle(id)} />
							)}
						</li>
					))}
				</ul>
			)}
		</SkeletonOf>
	);
}

const NOTHING = (
	<p className="rounded-xl bg-card p-6 text-center font-medium">No bookmarks</p>
);

function AccountBookmarks({
	bookmarks,
	meId,
}: {
	bookmarks: Bookmarks;
	meId: string;
}) {
	const query = useInfiniteQuery({
		getNextPageParam: (last: CursorPage<Bookmark>) => last.nextCursor,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) => listBookmarks(pageParam ?? undefined),
		queryKey: BOOKMARKS_KEY,
	});
	// Until the ids are read, or when they cannot be, nothing is known to be
	// taken off: the list itself says what is bookmarked.
	const idsRead = useQueryClient().getQueryData(BOOKMARK_IDS_KEY) !== undefined;
	// Classifieds orders are bookmarked on their own board, not listed here.
	const kept = rowsOf(query.data)
		.filter((bookmark) => bookmark.kind === "listing")
		// A bookmark taken off on this page leaves the list at once.
		.filter((bookmark) => !idsRead || bookmarks.has(bookmark.postId))
		.map(
			(bookmark): Kept => ({
				id: bookmark.postId,
				listing: isListing(bookmark.post) ? bookmark.post : null,
			})
		);
	if (query.error && kept.length === 0) {
		return (
			<QueryError
				className="rounded-xl bg-card"
				error={query.error}
				onRetry={() => query.refetch()}
				title="Couldn't load your bookmarks"
			/>
		);
	}
	if (!query.isPending && kept.length === 0) {
		return NOTHING;
	}
	return (
		<div>
			<KeptRows
				bookmarks={bookmarks}
				kept={query.isPending ? null : kept}
				meId={meId}
			/>
			<div className="pt-3">
				<LoadMore noun="bookmarks" query={query} restoreId="bookmarks" />
			</div>
		</div>
	);
}

function BrowserBookmarks({ bookmarks }: { bookmarks: Bookmarks }) {
	const reads = useQueries({
		queries: bookmarks.local.map((id) => ({
			queryFn: () => getTrade(id),
			queryKey: tradeKey(id),
			retry: false,
		})),
	});
	if (bookmarks.local.length === 0) {
		return NOTHING;
	}
	const { failed, rows } = keptBookmarks(bookmarks.local, reads);
	const failures = reads.filter((_, index) =>
		failed.includes(bookmarks.local[index] ?? "")
	);
	return (
		<div className="space-y-3">
			{failed.length > 0 ? (
				<QueryError
					className="rounded-xl bg-card"
					error={failures.find((read) => read.error)?.error}
					onRetry={() => Promise.all(failures.map((read) => read.refetch()))}
					title={failedTitle(failed.length, bookmarks.local.length)}
				/>
			) : null}
			{rows?.length === 0 ? null : (
				<KeptRows bookmarks={bookmarks} kept={rows} meId={null} />
			)}
		</div>
	);
}

export function BookmarksList({
	bookmarks,
	meId,
}: {
	bookmarks: Bookmarks;
	meId: string | null;
}) {
	return meId === null ? (
		<BrowserBookmarks bookmarks={bookmarks} />
	) : (
		<AccountBookmarks bookmarks={bookmarks} meId={meId} />
	);
}
