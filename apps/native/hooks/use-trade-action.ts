import type { OfferTransition, TradeOffer } from "@hype/contracts/market";
import { useQueryClient } from "@tanstack/react-query";
import type { InfiniteData, ItemsPage } from "@/lib/cache";
import { mapInfiniteItems } from "@/lib/cache";
import { keys, paths } from "@/lib/query-keys";
import type { TradeAction } from "@/lib/trades";
import { STATUS_AFTER } from "@/lib/trades";

import { rollback, snapshot } from "./optimistic";
import { useApiMutation } from "./use-api-mutation";

interface Vars {
	action: TradeAction;
	id: string;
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
		request: ({ action, id }) => ({
			method: "POST",
			path: paths.tradeAction(id, action),
		}),
		successMessage: (_data, { action }) => MESSAGES[action],
	});
}
