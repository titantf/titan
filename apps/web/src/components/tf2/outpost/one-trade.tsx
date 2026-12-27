"use client";

import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";

import { BackButton } from "@/components/site/back-link";
import { QueryError } from "@/components/site/query-state";
import { SkeletonOf } from "@/components/site/skullet";
import { ApiError } from "@/lib/api-client";

import type { GoTo } from "./outpost-address";
import { SAMPLE_TRADE } from "./outpost-sample";
import { TradeRow } from "./trade-row";
import type { Bookmarks } from "./use-bookmarks";
import { useTrade } from "./use-trades";

/** Why a trade is not here: gone for good, or a failure worth another try. */
export function TradeTrouble({
	error,
	onRetry,
}: {
	error: unknown;
	onRetry: () => void;
}) {
	if (error instanceof ApiError && error.status === 404) {
		return (
			<Empty className="rounded-xl bg-card">
				<EmptyHeader>
					<EmptyTitle>This trade is gone</EmptyTitle>
					<EmptyDescription>
						It was taken down, or the link is wrong. The other trades are under
						All trades.
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}
	return (
		<QueryError
			className="rounded-xl bg-card"
			error={error}
			onRetry={onRetry}
			title="Couldn't load this trade"
		/>
	);
}

/** One trade on its own, with its comments open: what a shared link shows. */
export function OneTrade({
	bookmarks,
	goTo,
	id,
	meId,
}: {
	bookmarks: Bookmarks;
	goTo: GoTo;
	id: string;
	meId: string | null;
}) {
	const trade = useTrade(id);
	return (
		<div className="space-y-4">
			<BackButton onClick={() => goTo({ show: "open", trade: "" })}>
				All trades
			</BackButton>
			<SkeletonOf
				data={trade.data}
				error={
					trade.error ? (
						<TradeTrouble error={trade.error} onRetry={() => trade.refetch()} />
					) : undefined
				}
				label="Loading the trade"
				sample={SAMPLE_TRADE}
			>
				{(listing) => (
					<TradeRow
						bookmarks={bookmarks}
						key={listing.id}
						listing={listing}
						meId={meId}
						talking
					/>
				)}
			</SkeletonOf>
		</div>
	);
}
