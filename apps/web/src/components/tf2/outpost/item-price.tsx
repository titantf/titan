// What TF2 items are worth on a trade (#1375): a short price under each
// picture, the full one with its source on hover, and what a side comes to.
// An item nobody knows a price of has no tag, and the total says so.

import {
	formatScrap,
	formatScrapShort,
	type ItemPrice,
	type PriceLine,
	totalPrice,
} from "@hype/contracts/tf2-trading";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel } from "@/lib/format";

/** The short price of a stack in words, for the tile's own label. */
export const priceWords = (price: ItemPrice, quantity: number): string =>
	formatScrapShort(price.scrap * quantity, price.keyScrap);

/** The price under a tile, for all of its stack. */
export function PriceTag({
	price,
	quantity,
}: {
	price: ItemPrice;
	quantity: number;
}) {
	return (
		<span
			aria-hidden
			className="-mx-0.5 mt-1 block whitespace-nowrap text-center font-medium text-[10px] text-muted-foreground tabular-nums leading-4 sm:text-[11px]"
		>
			{priceWords(price, quantity)}
		</span>
	);
}

function sourceText({ listings, source }: ItemPrice): string | null {
	// A key at the market's price keeps the source "shop".
	if (listings > 0) {
		return `Median of ${countLabel(listings, "backpack.tf listing")}`;
	}
	return source === "shop" ? "Key price in the titan.tf shop" : null;
}

/** The price in a tile's tooltip: in full, in gems, and where it is from. */
export function PriceNote({
	price,
	quantity,
}: {
	price: ItemPrice;
	quantity: number;
}) {
	const source = sourceText(price);
	return (
		<div className="mt-1.5 space-y-0.5 text-xs tabular-nums">
			<p className="flex flex-wrap items-center gap-x-2 font-medium">
				{formatScrap(price.scrap * quantity, price.keyScrap)}
				<CurrencyAmount amount={price.gems * quantity} currency="gems" />
			</p>
			{quantity > 1 ? (
				<p className="opacity-80">
					{formatScrap(price.scrap, price.keyScrap)} each
				</p>
			) : null}
			{source ? <p className="opacity-80">{source}</p> : null}
			{price.updatedAt ? (
				<p className="opacity-80">
					<RelativeTime date={price.updatedAt} prefix="Updated" withTitle />
				</p>
			) : null}
		</div>
	);
}

/** What one side of a trade comes to; nothing when no item has a price. */
export function SideTotal({
	lines,
	offers = false,
}: {
	lines: readonly PriceLine[];
	/** The side also takes offers in the trader's own words. */
	offers?: boolean;
}) {
	const total = totalPrice(lines);
	if (!total) {
		return null;
	}
	return (
		<p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-muted-foreground text-xs tabular-nums">
			<span>
				Total{" "}
				<span className="font-semibold text-foreground">
					{formatScrap(total.scrap, total.keyScrap)}
				</span>
			</span>
			<CurrencyAmount amount={total.gems} currency="gems" />
			{total.unpriced > 0 ? (
				<span>+ {countLabel(total.unpriced, "item")} without a price</span>
			) : null}
			{offers ? <span>+ offers</span> : null}
		</p>
	);
}
