"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { TagIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Coin3D } from "@/components/core/coin/coin-3d";
import { ConfirmButton } from "@/components/core/confirm-button";
import { CreditsIcon } from "@/components/core/currency-icon";
import { ItemImg, itemFrame, QualityTag } from "@/components/items/item-image";
import { feeWords } from "@/components/market/sell/sell-now-offer";
import type { Listing, MarketItem } from "@/components/market/types";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { formatCredits } from "@/lib/format";

import { BuyButton } from "./buy-button";
import type { MarketViewer } from "./types";

/**
 * Top of the item page: the item in its quality colour, the lowest price and
 * the main actions. `cheapest` is the cheapest credit listing the viewer can
 * buy (not their own); without one there is nothing to buy right now.
 * `sellNow` is the highest buy order the viewer could sell a copy into.
 */
export function ItemHero({
	item,
	cheapest,
	count,
	viewer,
	pending,
	onBuy,
	onPlaceOrder,
	sellNow,
	onSellNow,
	sellHref,
}: {
	item: MarketItem;
	cheapest: Listing | undefined;
	/** "12" or "12+" listings. */
	count: string;
	viewer: MarketViewer | null;
	pending: boolean;
	onBuy: (listing: Listing) => void;
	onPlaceOrder?: () => void;
	/** Cents a waiting buyer pays, when the viewer owns a copy to sell. */
	sellNow?: number | null;
	onSellNow?: () => void;
	/** Where "Sell yours" goes (the sell dialog with this item picked). */
	sellHref?: Route;
}) {
	const frame = itemFrame(item.quality);
	const name = [item.quality, plainText(item.name)].filter(Boolean).join(" ");
	return (
		<header
			className="market-hero relative overflow-hidden rounded-2xl bg-card"
			style={frame.style}
		>
			<div className="relative grid gap-x-6 gap-y-5 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
				<div className="flex min-w-0 items-center gap-4 sm:gap-6">
					<div
						className="item-frame flex size-24 shrink-0 items-center justify-center sm:size-36"
						{...frame}
					>
						<ItemImg
							alt={plainText(item.name)}
							className="p-1.5"
							image={item.image}
							priority
							quality={item.quality}
							size={144}
						/>
					</div>
					<div className="min-w-0 space-y-2">
						<QualityTag
							className="font-medium text-foreground text-sm"
							quality={item.quality}
						/>
						<h1 className="text-balance font-display font-extrabold text-[clamp(1.5rem,6.4vw,2.5rem)] uppercase leading-[0.95]">
							<ColouredText text={item.name} />
						</h1>
						{item.description ? (
							<p className="line-clamp-3 max-w-prose whitespace-pre-line text-muted-foreground text-sm">
								{item.description.replaceAll("\\n", "\n")}
							</p>
						) : null}
					</div>
				</div>
				<div className="flex flex-col gap-3 lg:min-w-64 lg:items-end lg:text-right">
					<div>
						{cheapest ? (
							<>
								<p className="text-muted-foreground text-xs">Starting at</p>
								<p className="flex items-center gap-2 font-display font-extrabold text-4xl tabular-nums leading-none sm:text-5xl lg:justify-end">
									<Coin3D size={40} />
									{formatCredits(cheapest.price)}
								</p>
							</>
						) : (
							<p className="font-display font-extrabold text-2xl uppercase leading-none">
								Not for sale right now
							</p>
						)}
						<p className="mt-1.5 text-muted-foreground text-xs">
							{count} listed
							{item.price > 0
								? `, shop price ${formatCredits(item.price)}`
								: ""}
						</p>
					</div>
					<div className="flex flex-wrap gap-2 lg:justify-end">
						{cheapest ? (
							<BuyButton
								className="max-sm:flex-1"
								item={item}
								label="Buy now"
								listing={cheapest}
								onBuy={onBuy}
								pending={pending}
								size="default"
								viewer={viewer}
							/>
						) : null}
						{sellNow && onSellNow ? (
							<ConfirmButton
								className="max-sm:flex-1"
								confirmLabel="Sell now"
								description={`A buyer is waiting at ${formatCredits(sellNow)}. Your ${name} leaves your inventory and ${formatCredits(sellNow, { unit: true })} is added to your balance right away. ${feeWords}.`}
								disabled={pending}
								onConfirm={onSellNow}
								size="default"
								title={`Sell your ${name} for ${formatCredits(sellNow)}?`}
								variant="secondary"
							>
								Sell now
								<span className="inline-flex items-center">
									(<CreditsIcon className="mr-0.5 size-4 scale-100" />
									{formatCredits(sellNow)})
								</span>
							</ConfirmButton>
						) : null}
						{onPlaceOrder ? (
							<Button
								className="max-sm:flex-1"
								onClick={onPlaceOrder}
								variant="outline"
							>
								Place buy order
							</Button>
						) : null}
						{sellHref ? (
							<Link
								className={buttonVariants({ variant: "ghost" })}
								href={sellHref}
							>
								<TagIcon data-icon="inline-start" />
								List yours
							</Link>
						) : null}
					</div>
				</div>
			</div>
		</header>
	);
}
