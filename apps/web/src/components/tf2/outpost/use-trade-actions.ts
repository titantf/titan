"use client";

// Bump and close of a trader's own trade. The lists read again after a
// refusal too: a trade can end while its page is open (closed in another tab,
// or its items left the backpack), and then its buttons have to go (#2964).

import type { Listing } from "@hype/contracts/tf2-trading";
import type { CloseAnswer } from "@hype/contracts/trade-close";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { bumpTrade, closeTrade } from "@/lib/tf2/trading";
import { toast } from "@/lib/toast";

import { tradeError } from "./trade-errors";
import { refreshTrades, showTrade } from "./use-trades";

export function useTradeActions(listing: Listing) {
	const client = useQueryClient();
	const bump = useMutation({
		mutationFn: () => bumpTrade(listing.id),
		onError: (error) => toast.error(tradeError(error, "Couldn't bump it.")),
		onSettled: () => refreshTrades(client),
		onSuccess: ({ bumpedAt }) => {
			toast.success("Bumped to the top.");
			// The cooldown shows now, so the button can't be pressed again while
			// the lists reload.
			showTrade(client, { ...listing, bumpedAt });
		},
	});
	const close = useMutation({
		mutationFn: (answer: CloseAnswer) => closeTrade(listing.id, answer),
		onError: (error) => toast.error(tradeError(error, "Couldn't close it.")),
		// Not waited for: the window closes at the answer, not after the lists.
		onSettled: () => {
			refreshTrades(client);
		},
		onSuccess: (closed) => {
			toast.success("Trade closed.");
			showTrade(client, closed);
		},
	});
	return { bump, close };
}
