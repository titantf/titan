"use client";

// Offering a spare copy for somebody's wishlist (#4987). It lives outside the
// window, like a gift (./use-gift-wish.ts): closed and opened again, the same
// press keeps its key, so it can never send two offers.
import { useInvalidateCommerce } from "@/components/commerce/hooks";
import {
	EMPTY_DRAFT,
	sendOfferBody,
} from "@/components/market/offer-builder/offer-draft";
import { sendOfferRequest } from "@/components/market/offer-source";
import type { SendOfferBody } from "@/components/market/types";
import { useMarketAction } from "@/components/market/use-market-action";

import type { WishPlayer } from "./wish-list";

export function useGiveWish({
	onSent,
	player,
}: {
	onSent: (itemId: string) => void;
	player: WishPlayer;
}) {
	const invalidate = useInvalidateCommerce();
	const offer = useMarketAction(
		async (
			{ body }: { body: SendOfferBody; itemId: string },
			{ idempotencyKey }
		) => {
			try {
				return await sendOfferRequest(body, idempotencyKey);
			} finally {
				// After a refusal too: the list still names a copy that is gone.
				invalidate();
			}
		},
		{
			onSuccess: (_sent, { itemId }) => onSent(itemId),
			success: () =>
				`Offer sent. ${player.name} has to accept it before anything moves.`,
		}
	);
	const send = (itemId: string, copyId: string, message: string) =>
		offer.mutate({
			body: sendOfferBody(
				{ ...EMPTY_DRAFT, mine: { ...EMPTY_DRAFT.mine, items: [copyId] } },
				message,
				player.id,
				"",
				true
			),
			itemId,
		});
	return { busy: offer.isPending, send };
}
