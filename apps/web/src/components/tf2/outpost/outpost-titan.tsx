"use client";

// The titan side of the Outpost (#1356). Trade posts for titan items moved
// here from their own board (titan-board.tsx): the "both" list that mixes titan
// posts and TF2 trades by their last bump.
// The posts and their pages (/market/posts/<code>) are the same as before;
// only the board page went.

import type { Listing } from "@hype/contracts/tf2-trading";
import type { ReactNode } from "react";

import { PostCard } from "@/components/market/posts/post-card";
import { POSTS_KEY, type TradePost } from "@/components/market/posts/types";
import { LoadMore, useCursorList } from "@/components/market/use-cursor-list";
import { QueryError, SkeletonList } from "@/components/site/query-state";

import { ANY_LOOK } from "./outpost-address";
import { KIND_NAMES, type TradeKind } from "./trade-kind";
import { TradeRow } from "./trade-row";
import type { Bookmarks } from "./use-bookmarks";
import { rowsOf, useOpenTrades } from "./use-trades";

type Row =
	| { at: number; kind: "tf2"; listing: Listing }
	| { at: number; kind: "titan"; post: TradePost };

const bumped = (iso: string) => Date.parse(iso) || 0;

/**
 * Both lists as one, last bumped first. A list with pages still to load
 * holds nothing newer than its last loaded row, so rows older than that are
 * kept back until it loads more: the order never jumps.
 */
export function mergeByBump(
	tf2: readonly Listing[],
	titan: readonly TradePost[],
	tf2More: boolean,
	titanMore: boolean
): Row[] {
	const rows: Row[] = [
		...tf2.map((listing) => ({
			at: bumped(listing.bumpedAt),
			kind: "tf2" as const,
			listing,
		})),
		...titan.map((post) => ({
			at: bumped(post.bumpedAt),
			kind: "titan" as const,
			post,
		})),
	].sort((a, b) => b.at - a.at);
	// A list still loading its first page holds everything back.
	const lastOf = (list: readonly { bumpedAt: string }[]) => {
		const last = list.at(-1);
		return last ? bumped(last.bumpedAt) : Number.POSITIVE_INFINITY;
	};
	const cutoff = Math.max(
		tf2More ? lastOf(tf2) : Number.NEGATIVE_INFINITY,
		titanMore ? lastOf(titan) : Number.NEGATIVE_INFINITY
	);
	return rows.filter((row) => row.at >= cutoff);
}

const rowKey = (row: Row) =>
	row.kind === "tf2" ? `tf2-${row.listing.id}` : `titan-${row.post.id}`;

function SourceError({
	error,
	kind,
	onRetry,
}: {
	error: unknown;
	kind: TradeKind;
	onRetry: () => void;
}) {
	return (
		<QueryError
			className="rounded-xl bg-card"
			error={error}
			onRetry={onRetry}
			title={`Couldn't load the trades for ${KIND_NAMES[kind]}`}
		/>
	);
}

/** A list with no first page yet; one that failed is not loading. */
function stillLoading(list: { error: unknown; isPending: boolean }): boolean {
	return list.isPending && !list.error;
}

/** Open trades of both kinds in one list, searched by item name. */
export function BothTrades({
	bookmarks,
	empty,
	meId,
	q,
}: {
	bookmarks: Bookmarks;
	/** What stands in for the list when neither kind has a trade. */
	empty: ReactNode;
	meId: string | null;
	q: string;
}) {
	const trades = useOpenTrades({ ...ANY_LOOK, q, side: "any" });
	const words = q.trim();
	const params = words ? { q: words } : {};
	const posts = useCursorList<TradePost>({
		params,
		path: "/api/market/posts",
		// The titan board's own key for the same search: one cache for both.
		queryKey: [...POSTS_KEY, "board", JSON.stringify(params)],
	});
	const tf2Rows = rowsOf(trades.data);
	// A failed list loads no more pages: it never holds the other one back.
	const tf2More = trades.hasNextPage && !trades.error;
	const titanMore = posts.query.hasNextPage && !posts.query.error;
	const rows = mergeByBump(tf2Rows, posts.items, tf2More, titanMore);
	if (stillLoading(trades) || stillLoading(posts.query)) {
		return (
			<div className="space-y-3">
				<SkeletonList className="h-44 rounded-xl" count={3} />
			</div>
		);
	}
	const errors = (
		<>
			{trades.error ? (
				<SourceError
					error={trades.error}
					kind="tf2"
					onRetry={() => trades.refetch()}
				/>
			) : null}
			{posts.query.error ? (
				<SourceError
					error={posts.query.error as Error}
					kind="titan"
					onRetry={() => posts.query.refetch()}
				/>
			) : null}
		</>
	);
	if (rows.length === 0) {
		return trades.error || posts.query.error ? (
			<div className="space-y-3">{errors}</div>
		) : (
			empty
		);
	}
	const loaded = [trades.data?.pages ?? [], posts.query.data?.pages ?? []];
	const more = {
		// Both load together: the one with more pages says how far it got.
		data: {
			pages: loaded.reduce<readonly unknown[]>(
				(most, pages) => (pages.length > most.length ? pages : most),
				[]
			),
		},
		fetchNextPage: () => {
			if (tf2More) {
				trades.fetchNextPage();
			}
			if (titanMore) {
				posts.query.fetchNextPage();
			}
		},
		hasNextPage: tf2More || titanMore,
		isFetchingNextPage:
			trades.isFetchingNextPage || posts.query.isFetchingNextPage,
	};
	return (
		<div className="space-y-3">
			{errors}
			<ul className="space-y-3">
				{rows.map((row) => (
					<li key={rowKey(row)}>
						{row.kind === "tf2" ? (
							<TradeRow
								bookmarks={bookmarks}
								listing={row.listing}
								meId={meId}
							/>
						) : (
							<PostCard post={row.post} />
						)}
					</li>
				))}
			</ul>
			<div className="pt-1">
				<LoadMore noun="trades" query={more} restoreId="both" />
			</div>
		</div>
	);
}
