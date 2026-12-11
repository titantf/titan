"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";
import { GavelIcon } from "lucide-react";
import type { Route } from "next";
import { useState } from "react";

import { AuctionBrowser } from "./auction-browser";
import { myAuctions, myBids, outbidCount } from "./auction-list";
import { AuctionRows } from "./auction-rows";
import { msLeft } from "./auction-rules";
import type { Auction } from "./types";

export type HouseScope = "all" | "bids" | "mine";

const running = (auctions: Auction[], now: number) =>
	auctions.filter((a) => msLeft(a, now) > 0).length;

/**
 * The "Auctions" tab of the Marketplace: every running auction, and for a
 * signed-in player "My bids" and "My auctions". The counts are the running
 * ones; "My bids" says how many need an answer.
 */
export function AuctionHouse({
	auctions,
	now,
	signedIn,
	hrefOf,
	onStart,
	initialScope = "all",
}: {
	/** Running auctions, plus the viewer's own recent ended ones. */
	auctions: Auction[];
	now: number;
	signedIn: boolean;
	hrefOf: (auction: Auction) => Route;
	/** Opens the sell dialog on "Auction". */
	onStart: () => void;
	initialScope?: HouseScope;
}) {
	const [scope, setScope] = useState<HouseScope>(
		signedIn ? initialScope : "all"
	);
	const bids = myBids(auctions, now);
	const mine = myAuctions(auctions, now);
	const outbid = outbidCount(auctions, now);

	return (
		<div className="space-y-4">
			{signedIn ? (
				<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
					<Tabs
						onValueChange={(value) => setScope(value as HouseScope)}
						value={scope}
					>
						<TabsList variant="line">
							<TabsTrigger value="all">All auctions</TabsTrigger>
							<TabsTrigger value="bids">
								My bids
								<Badge variant={outbid > 0 ? "destructive" : "secondary"}>
									{running(bids, now)}
									<span className="sr-only">
										{" "}
										running{outbid > 0 ? `, ${outbid} outbid` : ""}
									</span>
								</Badge>
							</TabsTrigger>
							<TabsTrigger value="mine">
								My auctions
								<Badge variant="secondary">
									{running(mine, now)}
									<span className="sr-only"> running</span>
								</Badge>
							</TabsTrigger>
						</TabsList>
					</Tabs>
					<Button onClick={onStart} size="sm" variant="outline">
						<GavelIcon data-icon="inline-start" />
						Start an auction
					</Button>
				</div>
			) : null}
			{scope === "all" ? (
				<AuctionBrowser auctions={auctions} hrefOf={hrefOf} now={now} />
			) : null}
			{scope === "bids" ? (
				<AuctionRows
					aside={
						outbid > 0
							? `${outbid} outbid, your credits are back`
							: "Held bids come back when you are outbid"
					}
					auctions={bids}
					empty="You have not bid on anything yet. A bid is held from your balance until someone outbids you."
					hrefOf={hrefOf}
					id="my-bids"
					now={now}
					title="My bids"
				/>
			) : null}
			{scope === "mine" ? (
				<AuctionRows
					aside="Each running auction uses one shelf"
					auctions={mine}
					empty="You have no auctions. Start one from your inventory: it uses one shelf of your stall."
					hrefOf={hrefOf}
					id="my-auctions"
					now={now}
					title="My auctions"
				/>
			) : null}
		</div>
	);
}
