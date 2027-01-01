"use client";

import { plainText, shownName } from "@hype/contracts/colour-codes";
import type { ItemViewerState } from "@hype/contracts/market-exchange";
import { SHINY_LABEL } from "@hype/contracts/shiny";
import { Button } from "@hype/ui/components/button";
import { TagIcon } from "lucide-react";
import { Coin3D } from "@/components/core/coin/coin-3d";
import { ConfirmButton } from "@/components/core/confirm-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { Credits } from "@/components/core/num";
import { QualityTag } from "@/components/items/item-image";
import { ItemTile } from "@/components/items/item-tile";
import { ItemPreview } from "@/components/items/preview/item-preview";
import { shownItem } from "@/components/items/preview/preview-from";
import { useItemPreview } from "@/components/items/preview/use-item-preview";
import { ShareToFeedButton } from "@/components/items/share/share-to-feed";
import { creditPrice } from "@/components/market/browse/price-words";
import { feeWords } from "@/components/market/sell/sell-now-offer";
import { SellCopyButton } from "@/components/market/sell-copy-button";
import type { Listing, MarketItem } from "@/components/market/types";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { DetailHero } from "@/components/site/detail-hero";
import { useT } from "@/i18n/provider";
import { formatCredits } from "@/lib/format";
import {
	ITEM_DESCRIPTION_CLASS,
	itemDescriptionText,
} from "@/lib/item-description";
import { qualityColor } from "@/lib/items";

import { BuyButton } from "./buy-button";
import type { MarketViewer } from "./types";

/** Nothing to buy: right now, or not any more with the reason under it. */
function NotForSale({ stopped }: { stopped?: string }) {
	const t = useT();
	return (
		<>
			<p className="font-display font-extrabold text-2xl uppercase leading-none">
				{stopped ? t("Not for sale any more") : t("Not for sale right now")}
			</p>
			{stopped ? <p className="mt-1.5 text-sm">{stopped}</p> : null}
		</>
	);
}

/** How many are listed, and the shop price when the shop sells the item. */
function ListedLine({
	item,
	listed,
}: {
	item: MarketItem;
	listed: string | null;
}) {
	const t = useT();
	const shopPrice = creditPrice(item);
	return (
		<p className="mt-1.5 text-muted-foreground text-xs empty:hidden">
			{listed === null ? null : t("{listed} listed", { listed })}
			{listed !== null && shopPrice > 0 ? ", " : null}
			{shopPrice > 0 ? (
				<>
					{item.shopValue === undefined
						? "shop price"
						: "shop price in gems is worth"}{" "}
					<CurrencyAmount amount={shopPrice} currency="credits" />
				</>
			) : null}
		</p>
	);
}

/**
 * Top of the item page: the shared detail hero in the item's quality
 * colour, the item beside its name and its in-game preview, the lowest
 * price and the main actions. `cheapest` is the cheapest credit listing the viewer can
 * buy (not their own); without one there is nothing to buy right now.
 * `count` is null while the listings are unknown (their read failed): the
 * hero then claims neither a price nor "not for sale".
 * `sellNow` is the highest buy order the viewer could sell a copy into, and
 * `sellMarks` what is special about that copy: the question names it.
 * `stopped` says why the item can't be sold any more; the listings that are
 * still open are then no offer, so they are not counted.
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
	sellMarks,
	onSellNow,
	copyId,
	stopped,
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
	sellMarks?: ItemViewerState["sellMarks"];
	onSellNow?: () => void;
	/** The viewer's copy that "List yours" puts on the market. */
	copyId?: string | null;
	stopped?: string;
}) {
	const t = useT();
	const listed = stopped ? null : count;
	// The item's in-game preview (the same one the shop dialog and the
	// inspect window show); nothing for items without one. A kept weapon's
	// preview needs one copy: the cheapest on sale stands for the rest.
	const preview = useItemPreview(
		shownItem({ ...item, serial: item.serial ?? cheapest?.serial })
	);
	const special = Boolean(sellMarks?.shiny || sellMarks?.unusual);
	const name = [
		sellMarks?.shiny && SHINY_LABEL,
		sellMarks?.unusual && "Unusual",
		item.quality,
		plainText(item.name),
	]
		.filter(Boolean)
		.join(" ");
	return (
		<DetailHero
			accent={qualityColor(item.quality)}
			aside={
				<div className="flex flex-col gap-3 lg:min-w-64 lg:items-end lg:text-right">
					<div>
						{cheapest ? (
							<>
								<p className="text-muted-foreground text-xs">
									{t("Starting at")}
								</p>
								<p className="flex items-center gap-2 font-display font-extrabold text-4xl tabular-nums leading-none sm:text-5xl lg:justify-end">
									<Coin3D size={40} />
									<Credits bare cents={cheapest.price} />
								</p>
							</>
						) : null}
						{cheapest || count === null ? null : (
							<NotForSale stopped={stopped} />
						)}
						<ListedLine item={item} listed={listed} />
					</div>
					<div className="flex flex-wrap gap-2 lg:justify-end">
						{cheapest ? (
							<BuyButton
								className="max-sm:flex-1"
								item={item}
								label={t("Buy now")}
								listing={cheapest}
								onBuy={onBuy}
								pending={pending}
								size="default"
								viewer={viewer}
							/>
						) : null}
						{sellNow && onSellNow ? (
							<ConfirmButton
								busy={pending}
								className="max-sm:flex-1"
								confirmLabel={t("Sell now")}
								description={
									<>
										A buyer is waiting at{" "}
										<CurrencyAmount amount={sellNow} currency="credits" />. Your{" "}
										{name} leaves your inventory and{" "}
										<CurrencyAmount amount={sellNow} currency="credits" /> is
										added to your balance right away. {feeWords}.
										{special
											? ` ${t("A buy order pays nothing extra for a Shiny or Unusual copy.")}`
											: null}
									</>
								}
								onConfirm={onSellNow}
								size="default"
								title={t("Sell your {name} for {price}?", {
									name,
									price: formatCredits(sellNow, { unit: true }),
								})}
								variant="secondary"
							>
								{t("Sell now")}
								<span className="inline-flex items-center">
									(<Credits cents={sellNow} />)
								</span>
							</ConfirmButton>
						) : null}
						{onPlaceOrder ? (
							<Button
								className="max-sm:flex-1"
								onClick={onPlaceOrder}
								variant="outline"
							>
								{t("Place buy order")}
							</Button>
						) : null}
						{copyId ? (
							<SellCopyButton copyId={copyId} variant="outline">
								<TagIcon data-icon="inline-start" />
								{t("List yours")}
							</SellCopyButton>
						) : null}
						<ShareToFeedButton
							name={item.name}
							size="default"
							target={{ place: "market", ref: item.id }}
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
				<div className="w-24 sm:w-36">
					<ItemTile
						item={item}
						preview={false}
						priority
						size="fill"
						sizes="144px"
						tooltip={false}
						turning
					/>
				</div>
			}
			title={<ColouredText text={shownName(item)} />}
		>
			{item.description ? (
				<p
					className={`${ITEM_DESCRIPTION_CLASS} max-w-prose text-muted-foreground text-sm`}
				>
					{itemDescriptionText(item.description)}
				</p>
			) : null}
			<ItemPreview className="mt-3 max-w-md" item={preview.item} />
		</DetailHero>
	);
}
