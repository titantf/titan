"use client";

// The buttons to get a player what they want (#4987): give a spare copy, buy
// it as a gift, or read where it comes from.
import { Button } from "@hype/ui/components/button";
import { ArrowLeftRightIcon, GiftIcon } from "lucide-react";
import Link from "next/link";

import { ShopPrice } from "@/components/commerce/shop-price";
import {
	SALE_BLOCK_TEXT,
	useSaleBlock,
} from "@/components/commerce/use-sale-block";

import type { WishOption } from "./wish-list";
import { howToGetHref, WISH_ACTION } from "./wish-parts";
import type { WishAct } from "./wish-windows";

export function WishWays({
	onAct,
	size = "default",
	wish,
}: {
	onAct: (act: WishAct) => void;
	size?: "default" | "sm";
	wish: WishOption;
}) {
	const { item, mine, shop } = wish;
	const block = useSaleBlock(shop?.saleRules);
	if (!(mine || shop)) {
		return (
			<Button
				className={WISH_ACTION}
				nativeButton={false}
				render={<Link href={howToGetHref(item)} />}
				size={size}
				variant="secondary"
			>
				How to get it
			</Button>
		);
	}
	return (
		<>
			{mine ? (
				<Button
					className={WISH_ACTION}
					onClick={() => onAct({ kind: mine.canGive ? "give" : "trade", wish })}
					size={size}
				>
					<ArrowLeftRightIcon />
					{mine.canGive ? "Give yours" : "Trade yours"}
				</Button>
			) : null}
			{block && !mine ? (
				<Button
					className={WISH_ACTION}
					disabled
					size={size}
					variant="secondary"
				>
					{SALE_BLOCK_TEXT[block]}
				</Button>
			) : null}
			{shop && !block ? (
				<Button
					className={WISH_ACTION}
					onClick={() => onAct({ kind: "gift", wish })}
					size={size}
					variant={mine ? "secondary" : "default"}
				>
					<GiftIcon />
					Gift <ShopPrice amount={shop.salePrice} currency={shop.currency} />
				</Button>
			) : null}
		</>
	);
}
