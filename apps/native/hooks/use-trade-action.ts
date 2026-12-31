import type { OfferTransition, TradeOffer } from "@hype/contracts/market";
import { useQueryClient } from "@tanstack/react-query";

import {
	type InfiniteData,
	type ItemsPage,
	mapInfiniteItems,
} from "@/lib/cache";
import { keys, paths } from "@/lib/query-keys";
import { STATUS_AFTER, type TradeAction } from "@/lib/trades";

import { rollback, snapshot } from "./optimistic";
import { useApiMutation } from "./use-api-mutation";

interface Vars {
	action: TradeAction;
	id: string;
	/** How the items on the offer the player sees look; accepting sends it. */
	looks?: TradeOffer["looks"];
	/** The trade tax on the offer the player sees; accepting needs it (#147). */
	taxPercent?: number;
}

const MESSAGES: Record<TradeAction, string> = {
	accept: "Trade accepted",
	cancel: "Offer cancelled",
	decline: "Offer declined",
};

/** Accept / decline / cancel a trade offer with an optimistic status change. */
export function useTradeAction() {
	const queryClient = useQueryClient();
	return useApiMutation<
		Vars,
		OfferTransition,
		Awaited<ReturnType<typeof snapshot>>
	>({
		invalidate: ({ action, id }) => [
			keys.tradesAll(),
			keys.trade(id),
			keys.tradeCounts(),
			...(action === "accept" ? [keys.me(), keys.inventory()] : []),
		],
		onError: (_error, _vars, saved) => rollback(queryClient, saved),
		onMutate: async ({ action, id }) => {
			const saved = await snapshot(queryClient, [
				keys.tradesAll(),
				keys.trade(id),
			]);
			const status = STATUS_AFTER[action];
			const edit = (offer: TradeOffer) =>
				offer.id === id ? { ...offer, status } : offer;
			queryClient.setQueriesData<InfiniteData<ItemsPage<TradeOffer>>>(
				{ queryKey: keys.tradesAll() },
				(data) => mapInfiniteItems(data, edit)
			);
			queryClient.setQueryData<TradeOffer>(keys.trade(id), (offer) =>
				offer ? edit(offer) : offer
			);
			return saved;
		},
		once: true,
		request: ({ action, id, looks, taxPercent = 0 }) => ({
			...(action === "accept" ? { body: { looks, taxPercent } } : {}),
			method: "POST",
			path: paths.tradeAction(id, action),
		}),
		successMessage: (_data, { action }) => MESSAGES[action],
	});
}
