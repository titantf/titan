"use client";

import type { TradeOffer } from "@hype/contracts/market";
import { cn } from "@hype/ui/lib/utils";

import { ReportContentDialog } from "@/components/support/report-content-dialog";

import { RateTradeDialog } from "./rate-trade-lazy";
import { RATING_LABEL, RATING_TONE } from "./reputation-format";

/** Under a finished trade: rate it or read the rating given, and report it. */
export function FinishedTrade({
	name,
	offer,
}: {
	/** The other player. */
	name: string;
	offer: TradeOffer;
}) {
	const { canRate, id, myRating } = offer;
	return (
		<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
			{canRate ? <RateTradeDialog name={name} offerId={id} /> : null}
			{myRating ? (
				<p className="min-w-0 break-words text-muted-foreground text-xs">
					You rated this trade{" "}
					<span className={cn("font-medium", RATING_TONE[myRating.value])}>
						{RATING_LABEL[myRating.value].toLowerCase()}
					</span>
					{myRating.comment ? `: ${myRating.comment}` : "."}
				</p>
			) : null}
			<div className="ml-auto">
				<ReportContentDialog targetId={id} type="trade_offer" />
			</div>
		</div>
	);
}
