"use client";

import { auctionPhase, msLeft } from "@hype/contracts/auction-rules";
import { shownCopyName } from "@hype/contracts/shiny";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { CurrencyText } from "@/components/core/currency-amount";
import { ItemTile } from "@/components/items/item-tile";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { RelativeTime } from "@/components/site/relative-time";

import { timeLeftText } from "./auction-clock";
import { rowNote, shownState } from "./auction-list";
import { Panel } from "./panel";
import { StatePill } from "./state-pill";
import type { Auction } from "./types";
import { BID_HASH } from "./views";

/**
 * "My bids" and "My auctions": one row per auction with the viewer's state,
 * what is held or owed in a sentence, and the time left. Running auctions
 * come first, the soonest end on top.
 */
export function AuctionRows({
	id,
	title,
	aside,
	auctions,
	now,
	hrefOf,
	empty,
}: {
	id: string;
	title: string;
	aside?: string;
	auctions: Auction[];
	now: number;
	hrefOf: (auction: Auction) => Route;
	/** Shown instead of the rows when there are none. */
	empty: ReactNode;
}) {
	return (
		<Panel aside={aside} id={id} title={title}>
			{auctions.length === 0 ? (
				<div className="px-4 py-8 text-center text-muted-foreground text-sm">
					{empty}
				</div>
			) : (
				<ul className="space-y-0.5 p-2">
					{auctions.map((auction) => {
						const state = shownState(auction, now);
						const phase = auctionPhase(auction, now);
						return (
							<li className="flex items-center gap-1" key={auction.id}>
								<Link
									className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg px-2 py-2 hover:bg-tint"
									href={hrefOf(auction)}
									prefetch={false}
								>
									<ItemTile
										beside="name and quality"
										item={auction.item}
										size={44}
										tooltip={false}
									/>
									<div className="min-w-0 flex-1">
										<p className="truncate font-medium text-sm">
											{auction.item.quality}{" "}
											<ColouredText text={shownCopyName(auction.item)} />
										</p>
										<p className="text-muted-foreground text-xs">
											<CurrencyText>{rowNote(auction, state)}</CurrencyText>
										</p>
									</div>
									<div className="flex shrink-0 items-center justify-between gap-1 max-sm:basis-full max-sm:pl-14 sm:flex-col sm:items-end sm:text-right">
										<StatePill size="sm" state={state} />
										<span
											className={cn(
												"text-xs tabular-nums",
												phase === "closing"
													? "font-semibold text-warning"
													: "text-muted-foreground"
											)}
										>
											{phase === "ended" ? (
												<RelativeTime date={auction.endsAt} prefix="Ended" />
											) : (
												`${timeLeftText(msLeft(auction, now))} left`
											)}
										</span>
									</div>
								</Link>
								{state === "outbid" ? (
									<Button
										nativeButton={false}
										render={
											<Link
												href={`${hrefOf(auction)}${BID_HASH}` as Route}
												prefetch={false}
											/>
										}
										size="sm"
									>
										Bid again
									</Button>
								) : null}
							</li>
						);
					})}
				</ul>
			)}
		</Panel>
	);
}
