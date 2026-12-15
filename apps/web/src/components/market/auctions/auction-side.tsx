import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { formatCredits } from "@/lib/format";
import {
	AUCTION_RULES,
	feeOf,
	nextMinBid,
	payoutOf,
	type ViewerState,
} from "./auction-rules";
import { Panel } from "./panel";
import type { Auction, MarketViewer } from "./types";

/** One credit amount: every row in these panels is one. */
function Row({
	label,
	value,
	strong = false,
}: {
	label: string;
	value: ReactNode;
	strong?: boolean;
}) {
	return (
		<div className="flex justify-between gap-3">
			<dt className="text-muted-foreground">{label}</dt>
			<dd
				className={cn(
					"inline-flex items-center gap-1 tabular-nums",
					strong && "font-semibold"
				)}
			>
				<CreditsIcon className="size-3.5" />
				{value}
			</dd>
		</div>
	);
}

const HELD_NOTE: Partial<Record<ViewerState, string>> = {
	leading:
		"Your bid is held from your balance. It comes back the moment someone outbids you. If you win, it pays for the item.",
	outbid:
		"Your bid came back to your balance when you were outbid. Nothing is held now.",
	watching:
		"A bid is held from your balance. It comes back the moment someone outbids you.",
};

/** The viewer's credits in this auction: what is held and what is free. */
export function YourBidPanel({
	auction,
	state,
	viewer,
}: {
	auction: Auction;
	state: ViewerState;
	viewer: MarketViewer;
}) {
	const mine = auction.viewer?.myBid ?? null;
	return (
		<Panel id="your-bid" title="Your credits">
			<dl className="space-y-1.5 px-4 py-3 text-sm">
				{mine === null ? null : (
					<Row
						label={state === "leading" ? "Your bid, held" : "Your last bid"}
						strong
						value={
							state === "leading"
								? formatCredits(mine)
								: `${formatCredits(mine)}, returned`
						}
					/>
				)}
				<Row label="Free balance" value={<Credits cents={viewer.credits} />} />
				<Row
					label={state === "outbid" ? "To lead again" : "Next bid from"}
					value={<Credits cents={nextMinBid(auction)} />}
				/>
			</dl>
			<p className="mx-3 mb-3 rounded-lg bg-tint px-3 py-2 text-muted-foreground text-xs">
				{HELD_NOTE[state]}
			</p>
		</Panel>
	);
}

/** For the seller: what the auction pays if it ended at the leading bid. */
export function PayoutPanel({ auction }: { auction: Auction }) {
	const bid = auction.currentBid;
	return (
		<Panel id="payout" title="If it ended now">
			{bid === null ? (
				<p className="px-4 py-3 text-muted-foreground text-sm">
					No bids yet. If nobody bids, the item comes back to your inventory and
					there is no fee.
				</p>
			) : (
				<dl className="space-y-1.5 px-4 py-3 text-sm">
					<Row label="Leading bid" value={<Credits cents={bid} />} />
					<Row
						label={`Fee, ${AUCTION_RULES.feePct}%`}
						value={`−${formatCredits(feeOf(bid))}`}
					/>
					<Row
						label="You get"
						strong
						value={<Credits cents={payoutOf(bid)} />}
					/>
				</dl>
			)}
		</Panel>
	);
}
