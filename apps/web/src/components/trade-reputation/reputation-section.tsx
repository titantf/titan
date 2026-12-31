"use client";

// Trade reputation on a profile's Trades tab (#1695): the score, the ratings
// by kind and the latest comments. Staff remove a rating with a reason; the
// rated player reports one.
import type {
	PlayerReputation,
	TradeRating,
	TradeReputation,
} from "@hype/contracts/trade-reputation";
import { TRADE_RATING_VALUES } from "@hype/contracts/trade-reputation-limits";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useInfiniteQuery } from "@tanstack/react-query";

import { ReasonDialog } from "@/components/core/reason-dialog";
import {
	MARKET_KEY,
	useMarketAction,
} from "@/components/market/use-market-action";
import { PlayerPicture } from "@/components/player/player-picture";
import { ReadFlairName } from "@/components/player/read-flair-name";
import { PlayerBadges } from "@/components/player/row-badges";
import { QueryError, SkeletonList } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { PlayerLink } from "@/components/social/profile-hover";
import { TradesSection } from "@/components/social/profile-trades-market";
import { ReportContentDialog } from "@/components/support/report-content-dialog";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";

import {
	RATING_LABEL,
	RATING_TONE,
	scoreText,
	scoreTone,
} from "./reputation-format";

function Totals({ reputation }: { reputation: TradeReputation }) {
	return (
		<div className="flex flex-wrap items-center gap-x-6 gap-y-3">
			<p className="flex items-baseline gap-2">
				<span
					className={cn(
						"font-display font-extrabold text-3xl tabular-nums leading-none",
						scoreTone(reputation.score)
					)}
				>
					{scoreText(reputation.score)}
				</span>
				<span className="text-muted-foreground text-sm">
					trade score, {countLabel(reputation.trades, "finished trade")}
				</span>
			</p>
			<dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
				{TRADE_RATING_VALUES.map((value) => (
					<div className="flex items-baseline gap-1.5" key={value}>
						<dt className="text-muted-foreground">{RATING_LABEL[value]}</dt>
						<dd
							className={cn("font-semibold tabular-nums", RATING_TONE[value])}
						>
							{reputation[value]}
						</dd>
					</div>
				))}
			</dl>
		</div>
	);
}

function RemoveRating({ rating }: { rating: TradeRating }) {
	const remove = useMarketAction(
		(reason: string, attempt) =>
			api.post(
				`/api/admin/trade-ratings/${rating.id}/remove`,
				{ reason },
				attempt
			),
		{ success: () => "The rating was removed." }
	);
	return (
		<ReasonDialog
			confirmLabel="Remove rating"
			description="It stops counting for the score and nobody sees it any more."
			destructive
			onConfirm={(reason) => remove.mutateAsync(reason)}
			title={`Remove the rating by ${rating.rater.name}?`}
			trigger={<Button busy={remove.isPending} size="xs" variant="outline" />}
		>
			Remove
		</ReasonDialog>
	);
}

function RatingRow({
	canRemove,
	canReport,
	rating,
}: {
	canRemove: boolean;
	canReport: boolean;
	rating: TradeRating;
}) {
	const { rater } = rating;
	const face = (
		<>
			<PlayerPicture className="size-6" player={rater} />
			<ReadFlairName className="truncate font-medium" steamId={rater.steamId}>
				{rater.name}
			</ReadFlairName>
			<PlayerBadges steamId={rater.steamId} />
		</>
	);
	const chip = "inline-flex min-w-0 items-center gap-2 text-sm";
	return (
		<li className="space-y-1 rounded-lg bg-tint px-3 py-2">
			<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
				{rater.steamId ? (
					<PlayerLink
						className={cn(chip, "hover:underline")}
						steamId={rater.steamId}
					>
						{face}
					</PlayerLink>
				) : (
					<span className={chip}>{face}</span>
				)}
				<span
					className={cn("font-semibold text-xs", RATING_TONE[rating.value])}
				>
					{RATING_LABEL[rating.value]}
				</span>
				<RelativeTime
					className="text-muted-foreground text-xs"
					date={rating.createdAt}
					withTitle
				/>
				{rating.counted ? null : (
					<span className="text-muted-foreground text-xs">
						Replaced by a newer rating
					</span>
				)}
				<span className="ml-auto flex items-center gap-1">
					{canReport ? (
						<ReportContentDialog targetId={rating.id} type="trade_rating" />
					) : null}
					{canRemove ? <RemoveRating rating={rating} /> : null}
				</span>
			</div>
			{rating.comment ? (
				<p className="break-words text-sm">{rating.comment}</p>
			) : null}
		</li>
	);
}

/** The ratings below the totals, or why there are none to see. */
function Ratings({ pages }: { pages: PlayerReputation[] }) {
	const [first] = pages;
	const items = pages.flatMap((page) => page.items);
	if (!first || items.length === 0) {
		return (
			<p className="text-muted-foreground text-sm">
				{first?.private ? "The ratings are private." : "No ratings yet."}
			</p>
		);
	}
	return (
		<ul className="space-y-2">
			{items.map((rating) => (
				<RatingRow
					canRemove={first.canRemove}
					canReport={first.canReport}
					key={rating.id}
					rating={rating}
				/>
			))}
		</ul>
	);
}

export function ReputationSection({ steamId }: { steamId: string }) {
	const query = useInfiniteQuery({
		getNextPageParam: (last: PlayerReputation) => last.nextCursor ?? undefined,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			api.get<PlayerReputation>(`/api/market/reputation/${steamId}`, {
				cursor: pageParam,
			}),
		queryKey: [...MARKET_KEY, "reputation", steamId],
	});
	const pages = query.data?.pages ?? [];
	const [first] = pages;
	let body = <SkeletonList className="h-28 rounded-xl" count={1} />;
	if (first) {
		body = (
			<div className="space-y-4 rounded-xl bg-card p-4">
				<Totals reputation={first.reputation} />
				<Ratings pages={pages} />
				{query.hasNextPage ? (
					<Button
						busy={query.isFetchingNextPage}
						onClick={() => query.fetchNextPage()}
						size="sm"
						variant="outline"
					>
						Show more
					</Button>
				) : null}
			</div>
		);
	} else if (query.error) {
		body = (
			<QueryError
				className="rounded-xl bg-card"
				error={query.error}
				onRetry={() => query.refetch()}
				title="Couldn't load the trade reputation"
			/>
		);
	}
	return (
		<TradesSection
			note="After a finished trade both sides can rate it once."
			title="Trade reputation"
		>
			{body}
		</TradesSection>
	);
}
