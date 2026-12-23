"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { TagIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Coin3D } from "@/components/core/coin/coin-3d";
import { ConfirmButton } from "@/components/core/confirm-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { ItemImg, itemFrame, QualityTag } from "@/components/items/item-image";
import { ItemPreview } from "@/components/items/preview/item-preview";
import { fromMarketItem } from "@/components/items/preview/preview-from";
import { useItemPreview } from "@/components/items/preview/use-item-preview";
import { ShareToFeedButton } from "@/components/items/share/share-to-feed";
import { feeWords } from "@/components/market/sell/sell-now-offer";
import type { Listing, MarketItem } from "@/components/market/types";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { DetailHero } from "@/components/site/detail-hero";
import { formatCredits } from "@/lib/format";
import {
	ITEM_DESCRIPTION_CLASS,
	itemDescriptionClamp,
	itemDescriptionText,
} from "@/lib/item-description";
import { qualityColor } from "@/lib/items";

import { BuyButton } from "./buy-button";
import type { MarketViewer } from "./types";

/**
 * Top of the item page: the shared detail hero in the item's quality
 * colour, the item beside its name and its in-game preview, the lowest
 * price and the main actions. `cheapest` is the cheapest credit listing the viewer can
 * buy (not their own); without one there is nothing to buy right now.
 * `count` is null while the listings are unknown (their read failed): the
 * hero then claims neither a price nor "not for sale".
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
	/** "12" or "12+" listings; null when the listings could not be read. */
	count: string | null;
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
	// The item's in-game preview (the same one the shop dialog and the
	// inspect window show); nothing for items without one.
	const preview = useItemPreview(fromMarketItem(item));
	const name = [item.quality, plainText(item.name)].filter(Boolean).join(" ");
	return (
		<DetailHero
			accent={qualityColor(item.quality)}
			aside={
				<div className="flex flex-col gap-3 lg:min-w-64 lg:items-end lg:text-right">
					<div>
						{cheapest ? (
							<>
								<p className="text-muted-foreground text-xs">Starting at</p>
								<p className="flex items-center gap-2 font-display font-extrabold text-4xl tabular-nums leading-none sm:text-5xl lg:justify-end">
									<Coin3D size={40} />
									<Credits cents={cheapest.price} />
								</p>
							</>
						) : null}
						{cheapest || count === null ? null : (
							<p className="font-display font-extrabold text-2xl uppercase leading-none">
								Not for sale right now
							</p>
						)}
						<p className="mt-1.5 text-muted-foreground text-xs empty:hidden">
							{count === null ? null : `${count} listed`}
							{count !== null && item.price > 0 ? ", " : null}
							{item.price > 0 ? (
								<>
									shop price{" "}
									<CurrencyAmount amount={item.price} currency="credits" />
								</>
							) : null}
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
								description={
									<>
										A buyer is waiting at{" "}
										<CurrencyAmount amount={sellNow} currency="credits" />. Your{" "}
										{name} leaves your inventory and{" "}
										<CurrencyAmount amount={sellNow} currency="credits" /> is
										added to your balance right away. {feeWords}.
									</>
								}
								disabled={pending}
								onConfirm={onSellNow}
								size="default"
								title={`Sell your ${name} for ${formatCredits(sellNow)}?`}
								variant="secondary"
							>
								Sell now
								<span className="inline-flex items-center">
									(<CreditsIcon className="mr-0.5 size-4 scale-100" />
									<Credits cents={sellNow} />)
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
						<ShareToFeedButton
							name={item.name}
							size="default"
							target={{ place: "market", ref: item.id }}
							variant="ghost"
						/>
					</div>
				</div>
			}
			chips={
				<QualityTag
					className="font-medium text-foreground text-sm"
					quality={item.quality}
				/>
			}
			media={
				<div
					className="item-frame flex size-24 items-center justify-center sm:size-36"
					{...frame}
				>
					<ItemImg
						alt={plainText(item.name)}
						className="p-1.5"
						effect={{ fn: item.effect, type: item.type }}
						image={item.image}
						preview={false}
						priority
						quality={item.quality}
						size={144}
					/>
				</div>
			}
			title={<ColouredText text={item.name} />}
		>
			{item.description ? (
				<p
					className={`${itemDescriptionClamp(item.description, 3)} ${ITEM_DESCRIPTION_CLASS} max-w-prose text-muted-foreground text-sm`}
				>
					{itemDescriptionText(item.description)}
				</p>
			) : null}
			<ItemPreview className="mt-3 max-w-md" item={preview.item} />
		</DetailHero>
	);
}
