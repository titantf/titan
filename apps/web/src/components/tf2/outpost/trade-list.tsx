"use client";

// A list of trades, one row each, with the states every list of the Outpost
// shares: loading (Skullet, measured from sample trades), failed, nothing,
// and more to load.

import type { CursorPage } from "@hype/contracts/pagination";
import type { Listing } from "@hype/contracts/tf2-trading";
import type {
	InfiniteData,
	UseInfiniteQueryResult,
} from "@tanstack/react-query";
import type { ReactNode } from "react";

import { LoadMore } from "@/components/market/use-cursor-list";
import { QueryError } from "@/components/site/query-state";
import { useNewIds } from "@/components/site/section-visit";
import { SkeletonOf } from "@/components/site/skullet";
import { newFirst } from "@/hooks/use-news";

import { SAMPLE_TRADES } from "./outpost-sample";
import { TradeRow } from "./trade-row";
import type { Bookmarks } from "./use-bookmarks";
import { rowsOf } from "./use-trades";

export function TradeRows({
	bookmarks,
	listings,
	meId,
}: {
	bookmarks: Bookmarks;
	listings: readonly Listing[];
	meId: string | null;
}) {
	const newIds = useNewIds();
	return (
		<ul className="space-y-3">
			{newFirst(listings, (one) => newIds.has(one.id)).map((listing) => (
				<li key={listing.id}>
					<TradeRow bookmarks={bookmarks} listing={listing} meId={meId} />
				</li>
			))}
		</ul>
	);
}

/** Trades in rows, or their skeleton while `listings` is null. */
export function TradeRowsOf({
	bookmarks,
	listings,
	meId,
}: {
	bookmarks: Bookmarks;
	listings: readonly Listing[] | null;
	meId: string | null;
}) {
	return (
		<SkeletonOf data={listings} label="Loading trades" sample={SAMPLE_TRADES}>
			{(rows) => (
				<TradeRows bookmarks={bookmarks} listings={rows} meId={meId} />
			)}
		</SkeletonOf>
	);
}

export function TradeList({
	bookmarks,
	empty,
	meId,
	query,
}: {
	bookmarks: Bookmarks;
	/** What stands in for the list when it has no trade. */
	empty: ReactNode;
	meId: string | null;
	query: UseInfiniteQueryResult<InfiniteData<CursorPage<Listing>>>;
}) {
	const listings = rowsOf(query.data);
	if (query.error && listings.length === 0) {
		return (
			<QueryError
				className="rounded-xl bg-card"
				error={query.error}
				onRetry={() => query.refetch()}
				title="Couldn't load the trades"
			/>
		);
	}
	if (!query.isPending && listings.length === 0) {
		return empty;
	}
	return (
		<div>
			<TradeRowsOf
				bookmarks={bookmarks}
				listings={query.isPending ? null : listings}
				meId={meId}
			/>
			<div className="pt-3">
				<LoadMore noun="trades" query={query} restoreId="trades" />
			</div>
		</div>
	);
}
