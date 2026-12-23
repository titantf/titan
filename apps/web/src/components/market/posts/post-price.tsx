// The Market price of a titan item on a trade post (#1375): a tag under its
// picture, where it is from on hover, and what a side comes to.

import { CurrencyAmount } from "@/components/core/currency-amount";
import { countLabel } from "@/lib/format";

import type { PostTotal } from "./post-total";
import type { MarketPrice } from "./types";

export function MarketPriceTag({ price }: { price: MarketPrice }) {
	return (
		<span className="mt-1 block text-center font-medium text-[11px] text-muted-foreground leading-4">
			<CurrencyAmount amount={price.cents} currency="credits" />
		</span>
	);
}

export function MarketPriceNote({ price }: { price: MarketPrice }) {
	return (
		<p className="text-xs">
			<CurrencyAmount amount={price.cents} currency="credits" />{" "}
			{price.source === "sales"
				? "median of the last 7 days on the Market"
				: "lowest price on the Market"}
		</p>
	);
}

/** What one side of a post comes to; nothing when no item has a price. */
export function PostSideTotal({ total }: { total: PostTotal | null }) {
	if (!total) {
		return null;
	}
	return (
		<p className="flex flex-wrap items-center gap-x-2 text-muted-foreground text-xs">
			<span>
				Total{" "}
				<CurrencyAmount
					amount={total.cents}
					className="font-semibold text-foreground"
					currency="credits"
				/>
			</span>
			{total.gems > 0 ? (
				<CurrencyAmount amount={total.gems} currency="gems" />
			) : null}
			{total.unpriced > 0 ? (
				<span>+ {countLabel(total.unpriced, "item")} without a price</span>
			) : null}
		</p>
	);
}
