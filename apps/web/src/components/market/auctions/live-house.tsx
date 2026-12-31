"use client";

import { msUntilStart } from "@hype/contracts/auction-rules";
import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useState } from "react";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { MARKET_KEY } from "@/components/market/use-market-action";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { livePoll } from "@/lib/query-policy";

import { AuctionHouse } from "./auction-house";
import { newest } from "./auction-list";
import type { AuctionList } from "./types";
import { useNow } from "./use-now";
import { AUCTIONS_API, type AuctionScope, auctionHref } from "./views";

/* The start dialog loads the first time it opens. */
const StartAuctionDialog = dynamic(
	() => import("./start-auction-dialog").then((m) => m.StartAuctionDialog),
	{ ssr: false }
);

const POLL_MS = 15_000;

/** The auction house on the server's auctions, read again while it is open. */
export function LiveAuctionHouse({
	initial,
	playerAuctions,
	scope,
	signedIn,
}: {
	/** The page's own read, for the first paint. */
	initial: AuctionList;
	/** Players may put items up themselves (mayPutUp). */
	playerAuctions: boolean;
	scope: AuctionScope;
	signedIn: boolean;
}) {
	const [starting, setStarting] = useState(false);
	const startMounted = useOpenedOnce(starting);
	const query = useQuery({
		initialData: initial,
		queryFn: () => api.get<AuctionList>(AUCTIONS_API),
		queryKey: [...MARKET_KEY, "auctions", "list"],
		refetchInterval: livePoll(POLL_MS),
		retry: false,
	});
	const list = newest(query.data, initial);
	const now = useNow(Date.parse(list.now));
	const listed = list.auctions.filter(
		(a) => a.status === "active" && msUntilStart(a, now) === 0
	).length;
	return (
		<>
			<AuctionHouse
				auctions={list.auctions}
				hrefOf={(auction) => auctionHref(auction.id)}
				now={now}
				onStart={() => setStarting(true)}
				playerAuctions={playerAuctions}
				scope={scope}
				signedIn={signedIn}
			/>
			{scope === "all" && list.running > listed ? (
				<p className="text-muted-foreground text-sm">
					{formatNumber(list.running)} auctions run right now. These are the
					ones that end first.
				</p>
			) : null}
			{startMounted ? (
				<StartAuctionDialog
					now={now}
					onOpenChange={setStarting}
					open={starting}
				/>
			) : null}
		</>
	);
}
