"use client";

import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { ItemImage } from "@/components/market/item-tile";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { RelativeTime } from "@/components/site/relative-time";

import { timeLeftText } from "./auction-clock";
import { rowNote } from "./auction-list";
import { auctionPhase, msLeft, viewerState } from "./auction-rules";
import { Panel } from "./panel";
import { StatePill } from "./state-pill";
import type { Auction } from "./types";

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
						const state = viewerState(auction, now);
						const phase = auctionPhase(auction, now);
						return (
							<li key={auction.id}>
								<Link
									className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg px-2 py-2 hover:bg-tint"
									href={hrefOf(auction)}
									prefetch={false}
								>
									<ItemImage className="size-11 shrink-0" item={auction.item} />
									<div className="min-w-0 flex-1">
										<p className="truncate font-medium text-sm">
											{auction.item.quality}{" "}
											<ColouredText text={auction.item.name} />
										</p>
										<p className="text-muted-foreground text-xs">
											{rowNote(auction, state)}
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
							</li>
						);
					})}
				</ul>
			)}
		</Panel>
	);
}
