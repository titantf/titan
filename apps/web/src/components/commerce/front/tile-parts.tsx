"use client";

import { cn } from "@hype/ui/lib/utils";

import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";

import { OwnedChip } from "../owned-count";
import type { ShopItem } from "../types";

/** "-20%", top right of the art. */
export function OffBadge({ sale }: { sale: number }) {
	return sale > 0 ? (
		<span className="pointer-events-none absolute top-2 right-2 z-10 rounded-full bg-success px-2 py-0.5 font-bold text-background text-xs tabular-nums">
			-{Math.round(sale * 100)}%
		</span>
	) : null;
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
	item: Pick<ShopItem, "price" | "sale" | "salePrice">;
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
				<CreditsIcon className="size-[0.8em]" />
				<Credits cents={item.salePrice} />
				<span className="sr-only"> credits</span>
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
