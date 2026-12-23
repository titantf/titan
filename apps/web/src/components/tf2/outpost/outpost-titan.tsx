"use client";

// The titan side of the Outpost (#1356). Trade posts for titan items moved
// here from their own board: the board with its filters, your own posts, and
// the "both" list that mixes titan posts and TF2 trades by their last bump.
// The posts and their pages (/market/posts/<code>) are the same as before;
// only the board page went.

import type { Listing } from "@hype/contracts/tf2-trading";
import { buttonVariants } from "@hype/ui/components/button";
import Link from "next/link";
import { type ReactNode, useState } from "react";

import { filtersFromSearch } from "@/components/market/posts/board-query";
import { PostCard } from "@/components/market/posts/post-card";
import { PostsBoard } from "@/components/market/posts/posts-board";
import { POSTS_KEY, type TradePost } from "@/components/market/posts/types";
import { LoadMore, useCursorList } from "@/components/market/use-cursor-list";
import { QueryError, SkeletonList } from "@/components/site/query-state";

import { ANY_LOOK } from "./outpost-address";
import { KIND_NAMES, KindBadge, type TradeKind } from "./trade-kind";
import { TradeRow } from "./trade-row";
import type { Bookmarks } from "./use-bookmarks";
import { rowsOf, useOpenTrades } from "./use-trades";

export const NEW_POST_HREF = "/market/posts/new";

/** The titan board, its filters read from the page link once. */
export function TitanBoard({ signedIn }: { signedIn: boolean }) {
	const [filters] = useState(() =>
		filtersFromSearch(
			Object.fromEntries(new URLSearchParams(window.location.search)),
			signedIn
		)
	);
	return <PostsBoard initialFilters={filters} />;
}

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
	const more = {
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
				<LoadMore query={more} />
			</div>
		</div>
	);
}

/**
 * What a new trade is for: titan items open the trade post form, TF2 items
 * the Outpost's slot page. Both are big buttons, phone first.
 */
export function PostChooser({
	onTf2,
	onTitan,
}: {
	onTf2: () => void;
	/** Opens the titan form in place; without it the card goes to its page. */
	onTitan?: () => void;
}) {
	const card = buttonVariants({
		className:
			"flex h-auto flex-col items-start gap-2 whitespace-normal rounded-xl p-4 text-left sm:p-5",
		variant: "secondary",
	});
	const titan = (
		<>
			<KindBadge kind="titan" />
			<span className="font-semibold text-base">Post a Titan trade</span>
			<span className="font-normal text-muted-foreground text-sm">
				Items from your Titan inventory, credits and gems. Players send you an
				offer on titan.tf.
			</span>
		</>
	);
	return (
		<section aria-label="What are you trading?" className="space-y-3">
			<h3 className="font-display font-extrabold text-xl uppercase leading-none">
				What are you trading?
			</h3>
			<div className="grid gap-3 sm:grid-cols-2">
				{onTitan ? (
					<button className={card} onClick={onTitan} type="button">
						{titan}
					</button>
				) : (
					<Link className={card} href={NEW_POST_HREF}>
						{titan}
					</Link>
				)}
				<button className={card} onClick={onTf2} type="button">
					<KindBadge kind="tf2" />
					<span className="font-semibold text-base">Post a TF2 trade</span>
					<span className="font-normal text-muted-foreground text-sm">
						Items from your TF2 backpack for any TF2 items you want, keys and
						metal too. The trade itself happens in Steam.
					</span>
				</button>
			</div>
		</section>
	);
}
