"use client";

import { cn } from "@hype/ui/lib/utils";

import { Credits } from "@/components/core/num";

import { OwnedChip } from "../owned-count";
import { ShopPrice } from "../shop-price";
import type { ShopItem } from "../types";

/** "-20%": how every discount in the shop is written. */
export function SaleMark({
	sale,
	className,
}: {
	sale: number;
	className?: string;
}) {
	return sale > 0 ? (
		<span
			className={cn(
				"rounded-full bg-success px-2 py-0.5 font-bold text-background text-xs tabular-nums",
				className
			)}
		>
			-{Math.round(sale * 100)}%
		</span>
	) : null;
}

/** The discount, top right of the art. */
export function OffBadge({ sale }: { sale: number }) {
	return (
		<SaleMark
			className="pointer-events-none absolute top-2 right-2 z-10"
			sale={sale}
		/>
	);
}

/** "You own 3", top left of the art: absolute, so nothing moves when it loads. */
export function OwnedBadge({ itemId }: { itemId: string }) {
	return <OwnedChip className="absolute top-2 left-2 z-10" itemId={itemId} />;
}

/** The price, with the old one struck beside it during a deal. */
export function TilePrice({
	item,
	className,
}: {
	item: Pick<ShopItem, "currency" | "price" | "sale" | "salePrice">;
	className?: string;
}) {
	return (
		<span className="flex flex-wrap items-center gap-x-2">
			<span
				className={cn(
					"flex items-center gap-1 whitespace-nowrap font-display font-extrabold text-xl tabular-nums leading-none",
					className
				)}
			>
				<ShopPrice amount={item.salePrice} currency={item.currency} />
			</span>
			{item.sale > 0 ? (
				<s className="text-muted-foreground text-sm tabular-nums">
					<span className="sr-only">Was </span>
					<Credits cents={item.price} />
				</s>
			) : null}
		</span>
	);
}
