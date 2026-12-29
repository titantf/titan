"use client";

import { bidderLabel, nextMinBid } from "@hype/contracts/auction-rules";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { TimerResetIcon } from "lucide-react";
import { Fragment, useState } from "react";
import { Credits } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel } from "@/lib/format";

import { Panel } from "./panel";
import type { AuctionDetail } from "./types";

/** Rows shown before "Show all bids". */
const SHORT = 10;

/** What the newest bid did, or null when it neither leads nor won. */
function topWord(auction: AuctionDetail, ended: boolean): string | null {
	if (auction.status === "sold") {
		return "Won";
	}
	return ended ? null : "Leads";
}

/**
 * Every bid, newest first. Bidders are numbered, not named: nobody can
 * target or follow a player, and a duel between two bidders still shows.
 * The winner is in the item's public history, like the buyer of any sale.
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
	const top = topWord(auction, ended);
	return (
		<Panel
			aside={
				bids.length > 0
					? `${countLabel(auction.bidCount, "bid")} from ${countLabel(auction.bidderCount, "bidder")}`
					: undefined
			}
			id="bid-history"
			title="Bid history"
		>
			{bids.length === 0 ? (
				<p className="px-4 py-8 text-center text-muted-foreground text-sm">
					{ended ? (
						"Nobody bid on this auction."
					) : (
						<>
							No bids yet. The first bid has to be{" "}
							<Credits cents={nextMinBid(auction)} /> or more.
						</>
					)}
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
										{index === 0 && top ? (
											<span className="ml-2 rounded-full bg-muted px-1.5 py-0.5 font-medium text-muted-foreground text-xs">
												{top}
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
			{all && auction.bidCount > bids.length ? (
				<p className="px-4 pt-2 text-muted-foreground text-xs">
					Only the newest {bids.length} bids are listed.
				</p>
			) : null}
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
