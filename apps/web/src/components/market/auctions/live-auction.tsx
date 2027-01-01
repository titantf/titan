"use client";

import { AUCTION_RULES, msLeft, toInput } from "@hype/contracts/auction-rules";
import { useQuery } from "@tanstack/react-query";
import {
	MARKET_KEY,
	useMarketAction,
} from "@/components/market/use-market-action";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";
import { livePoll } from "@/lib/query-policy";

import { newest } from "./auction-list";
import { AuctionView } from "./auction-view";
import type { Auction, AuctionDetail, PlaceBidBody } from "./types";
import { useNow } from "./use-now";
import { AUCTION_VIEWS, AUCTIONS_API } from "./views";

const OPEN_POLL_MS = 10_000;
/** The last minutes, and until the server has settled the auction. */
const CLOSING_POLL_MS = 3000;

/** How soon to ask again; a settled auction never changes. */
function pollMs(auction: AuctionDetail | undefined): number | false {
	if (auction && auction.status !== "active") {
		return false;
	}
	const left = auction ? msLeft(auction, Date.parse(auction.now)) : 0;
	return left > AUCTION_RULES.extensionMs + OPEN_POLL_MS
		? OPEN_POLL_MS
		: CLOSING_POLL_MS;
}

/** What the toast says once the server took the bid. */
const bidDone = (auction: Auction) =>
	auction.status === "sold"
		? "The item is yours. It is in your inventory."
		: `You lead with ${formatCredits(auction.currentBid ?? 0)}.`;

/** One auction on the server's data: polled, with bids and cancelling. */
export function LiveAuction({ initial }: { initial: AuctionDetail }) {
	const path = `${AUCTIONS_API}/${initial.id}`;
	const { data: me } = useMe();
	const query = useQuery({
		initialData: initial,
		queryFn: () => api.get<AuctionDetail>(path),
		queryKey: [...MARKET_KEY, "auctions", initial.id],
		refetchInterval: livePoll<AuctionDetail>(pollMs),
		retry: false,
	});
	const auction = newest(query.data, initial);
	const now = useNow(Date.parse(auction.now));
	const bid = useMarketAction(
		(cents: number, attempt) => {
			const body: PlaceBidBody = { amount: toInput(cents) };
			return api.post<Auction>(`${path}/bids`, body, attempt);
		},
		{ credits: true, success: bidDone }
	);
	const cancel = useMarketAction(
		(id: string, attempt) =>
			api.post<Auction>(`${AUCTIONS_API}/${id}/cancel`, {}, attempt),
		{ success: () => "Auction cancelled. The item is back in your inventory." }
	);
	return (
		<AuctionView
			auction={auction}
			backHref={AUCTION_VIEWS.all.path}
			now={now}
			onBid={(cents, onTaken) => bid.mutate(cents, { onSuccess: onTaken })}
			onCancel={() => cancel.mutate(auction.id)}
			pending={bid.isPending || cancel.isPending}
			viewer={me ? { credits: me.balances.credits, userId: me.user.id } : null}
		/>
	);
}
