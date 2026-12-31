"use client";

// "Gift" on somebody's wishlist (#4987): the item and the player are filled
// in, the buyer sees the price and sends it.
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogFooter,
} from "@hype/ui/components/dialog";
import { GiftIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { ShopPrice } from "@/components/commerce/shop-price";
import {
	GetCurrencyButton,
	MissingNote,
} from "@/components/commerce/swap/get-currency-button";
import { OffFeedSwitch } from "@/components/items/off-feed-switch";
import { SignInLink } from "@/components/site/sign-in-link";
import { useMe } from "@/hooks/use-me";

import type { useGiftWish, WishPrice } from "./use-gift-wish";
import type { WishOption, WishPlayer } from "./wish-list";
import { WishWindowTop } from "./wish-window";

function SendButton({
	balance,
	busy,
	onSend,
	price,
}: {
	balance: number;
	busy: boolean;
	onSend: (button: HTMLElement) => void;
	price: WishPrice;
}) {
	const missing = price.amount - balance;
	if (missing > 0 && !busy) {
		return (
			<GetCurrencyButton
				amount={missing}
				className="max-md:h-11"
				currency={price.currency}
			/>
		);
	}
	return (
		<Button
			busy={busy}
			className="max-md:h-11"
			onClick={(event) => onSend(event.currentTarget)}
		>
			<GiftIcon />
			Send for <ShopPrice amount={price.amount} currency={price.currency} />
		</Button>
	);
}

export function GiftWishDialog({
	gift,
	onClose,
	player,
	wish,
}: {
	gift: ReturnType<typeof useGiftWish>;
	onClose: () => void;
	player: WishPlayer;
	wish: WishOption;
}) {
	const { data: me } = useMe();
	const here = usePathname();
	const [offFeed, setOffFeed] = useState(false);
	const price = gift.priceOf(wish);
	if (!price) {
		return null;
	}
	const balance = me?.balances[price.currency] ?? 0;
	return (
		<Dialog onOpenChange={(open) => (open ? undefined : onClose())} open>
			<DialogContent>
				<WishWindowTop item={wish.item} player={player} title="Send a gift" />
				{me ? (
					<OffFeedSwitch checked={offFeed} onCheckedChange={setOffFeed} />
				) : null}
				{me && balance < price.amount && !gift.busy ? (
					<MissingNote
						amount={price.amount - balance}
						className="text-muted-foreground text-sm sm:text-right"
						currency={price.currency}
						price={price.amount}
					/>
				) : null}
				<DialogFooter>
					{me ? (
						<SendButton
							balance={balance}
							busy={gift.busy}
							onSend={(button) => gift.send({ button, offFeed, price, wish })}
							price={price}
						/>
					) : (
						<Button
							className="max-md:h-11"
							nativeButton={false}
							render={<SignInLink callbackURL={here} />}
						>
							Sign in to send it
						</Button>
					)}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
