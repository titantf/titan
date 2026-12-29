"use client";

// The windows behind the buttons of somebody's wishlist and collection book
// (#4987): Gift, Give yours, Trade, and "just got this". Always on the page:
// the moment after a gift outlives its window.
import type { Dispatch, SetStateAction } from "react";

import { boughtWords } from "@/components/commerce/gift-purchase";
import { usePurchaseMoment } from "@/components/core/micro/purchase-moment";
import { toast } from "@/lib/toast";

import { GiftWishDialog } from "./gift-wish-dialog";
import { GiveWishDialog } from "./give-wish-dialog";
import { JustGotDialog } from "./just-got-dialog";
import { useGiftWish } from "./use-gift-wish";
import { useGiveWish } from "./use-give-wish";
import { afterOffer, type WishOption, type WishPlayer } from "./wish-list";
import { WishTradeDialog } from "./wish-trade-dialog";

/** The open window, with the item as it was when it was pressed. */
export interface WishAct {
	kind: "gift" | "give" | "gone" | "trade";
	wish: WishOption;
}

export function WishWindows({
	act,
	onAct,
	player,
}: {
	act: WishAct | null;
	onAct: Dispatch<SetStateAction<WishAct | null>>;
	player: WishPlayer;
}) {
	const moment = usePurchaseMoment();
	// Another window can be open by the time the answer is here: it stays.
	const swap = (wish: WishOption, next: WishAct | null) =>
		onAct((now) =>
			now === null || now.wish.item.id === wish.item.id ? next : now
		);
	const gift = useGiftWish({
		onGone: (wish) => swap(wish, { kind: "gone", wish }),
		onSent: (result, { button, wish }) => {
			const words = boughtWords(result);
			moment.celebrate({
				from: button,
				label: words.label,
				stamp: words.stamp,
			});
			toast.success(words.toast);
			swap(wish, null);
		},
		player,
	});
	const give = useGiveWish({
		onSent: (itemId) => onAct((now) => afterOffer(now, "give", itemId)),
		player,
	});
	const close = () => onAct(null);
	const mine = act?.wish.mine;
	return (
		<>
			{moment.layer}
			{act?.kind === "gift" ? (
				<GiftWishDialog
					gift={gift}
					onClose={close}
					player={player}
					wish={act.wish}
				/>
			) : null}
			{act?.kind === "give" && mine ? (
				<GiveWishDialog
					give={give}
					mine={mine}
					onClose={close}
					onTrade={() => onAct({ kind: "trade", wish: act.wish })}
					player={player}
					wish={act.wish}
				/>
			) : null}
			{act?.kind === "trade" && mine ? (
				<WishTradeDialog
					copyId={mine.copyId}
					onClose={close}
					onSent={() =>
						onAct((now) => afterOffer(now, "trade", act.wish.item.id))
					}
					player={player}
				/>
			) : null}
			{act?.kind === "gone" ? (
				<JustGotDialog onClose={close} player={player} wish={act.wish} />
			) : null}
		</>
	);
}
