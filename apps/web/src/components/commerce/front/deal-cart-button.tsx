"use client";

import type { SaleRules } from "@hype/contracts/commerce";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ShoppingBasketIcon } from "lucide-react";

import { useAddToCart } from "@/components/commerce/hooks";
import {
	SALE_BLOCK_TEXT,
	useSaleBlock,
} from "@/components/commerce/use-sale-block";
import { SignInLink } from "@/components/site/sign-in-link";
import { useMe } from "@/hooks/use-me";

/** A large or wide deal's "Add to cart"; signed out it signs in first. */
export function DealCartButton({
	itemId,
	className,
	rules,
}: {
	itemId: string;
	className?: string;
	rules?: SaleRules;
}) {
	const { data: me } = useMe();
	const addToCart = useAddToCart();
	const block = useSaleBlock(rules);
	if (!me) {
		return (
			<Button
				className={cn("max-md:h-11", className)}
				nativeButton={false}
				render={<SignInLink callbackURL="/shop" />}
				variant="outline"
			>
				Sign in to buy
			</Button>
		);
	}
	return (
		<Button
			busy={addToCart.isPending}
			className={cn("max-md:h-11", className)}
			disabled={block !== null}
			onClick={() => addToCart.mutate({ itemId })}
		>
			<ShoppingBasketIcon />
			{block ? SALE_BLOCK_TEXT[block] : "Add to cart"}
		</Button>
	);
}
