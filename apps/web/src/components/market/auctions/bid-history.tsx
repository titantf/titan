"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { TimerResetIcon } from "lucide-react";
import { Fragment, useState } from "react";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel, formatCredits } from "@/lib/format";

import { bidderLabel, nextMinBid } from "./auction-rules";
import { Panel } from "./panel";
import type { AuctionDetail } from "./types";

/** Rows shown before "Show all bids". */
const SHORT = 10;

/**
 * Every bid, newest first. Bidders are numbered, not named: nobody can
 * target or follow a player, and a duel between two bidders still shows.
 * The viewer's own bids read "You"; a bid that moved the end says so.
 */
export function BidHistory({
	auction,
	ended,
}: {
	auction: AuctionDetail;
	ended: boolean;
}) {
	const [all, setAll] = useState(false);
	const { bids } = auction;
	const shown = all ? bids : bids.slice(0, SHORT);
	return (
		<Panel
			aside={
				bids.length > 0
					? `${countLabel(bids.length, "bid")} from ${countLabel(auction.bidderCount, "bidder")}`
					: undefined
			}
			id="bid-history"
			title="Bid history"
		>
			{bids.length === 0 ? (
				<p className="px-4 py-8 text-center text-muted-foreground text-sm">
					{ended
						? "Nobody bid on this auction."
						: `No bids yet. The first bid has to be ${formatCredits(nextMinBid(auction))} or more.`}
				</p>
			) : (
				<table className="w-full text-sm">
					<thead className="text-left text-muted-foreground text-xs">
						<tr>
							<th className="px-4 py-2 font-medium" scope="col">
								Bidder
							</th>
							<th className="px-4 py-2 font-medium" scope="col">
								Bid
							</th>
							<th className="px-4 py-2 text-right font-medium" scope="col">
								Placed
							</th>
						</tr>
					</thead>
					<tbody>
						{shown.map((bid, index) => (
							<Fragment key={bid.id}>
								<tr className={cn(bid.mine && "bg-brand/10")}>
									<td className="px-4 py-2">
										<span className={cn(bid.mine && "font-semibold")}>
											{bidderLabel(bid.bidder, bid.mine)}
										</span>
										{index === 0 ? (
											<span className="ml-2 rounded-full bg-muted px-1.5 py-0.5 font-medium text-muted-foreground text-xs">
												{ended ? "Won" : "Leads"}
											</span>
										) : null}
									</td>
									<td
										className={cn(
											"px-4 py-2 tabular-nums",
											index === 0 ? "font-semibold" : "text-muted-foreground"
										)}
									>
										<span className="inline-flex items-center gap-1">
											<CreditsIcon className="size-3.5 scale-100" />
											<Credits cents={bid.amount} />
										</span>
									</td>
									<td className="whitespace-nowrap px-4 py-2 text-right text-muted-foreground">
										<RelativeTime date={bid.at} withTitle />
									</td>
								</tr>
								{bid.extendedTo ? (
									<tr className={cn(bid.mine && "bg-brand/10")}>
										<td
											className="px-4 pb-2 text-muted-foreground text-xs"
											colSpan={3}
										>
											<TimerResetIcon
												aria-hidden="true"
												className="mr-1 inline size-3.5 align-[-2px]"
											/>
											Placed in the last 5 minutes: the clock went back to 5:00.
										</td>
									</tr>
								) : null}
							</Fragment>
						))}
					</tbody>
				</table>
			)}
			{bids.length > SHORT ? (
				<div className="p-2">
					<Button
						aria-expanded={all}
						className="w-full"
						onClick={() => setAll((v) => !v)}
						size="sm"
						variant="ghost"
					>
						{all ? "Show fewer bids" : `Show all ${bids.length} bids`}
					</Button>
				</div>
			) : null}
		</Panel>
	);
}
