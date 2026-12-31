import type { CatalogRow } from "@hype/contracts/item-catalog-schemas";
import { cn } from "@hype/ui/lib/utils";

import { CurrencyAmount } from "@/components/core/currency-amount";

/** True when a shop sells the item now, for a price. */
export const inShop = (item: CatalogRow): boolean =>
	Boolean(item.soldIn) && item.price > 0;

/**
 * The item's price on a tile: the shop price (struck through under a sale),
 * else the lowest market listing, else nothing.
 */
export function CatalogPrice({
	item,
	className,
}: {
	item: CatalogRow;
	className?: string;
}) {
	if (inShop(item)) {
		const onSale = item.sale > 0 && item.salePrice < item.price;
		return (
			<span className={cn("flex items-center gap-1.5", className)}>
				<CurrencyAmount
					amount={onSale ? item.salePrice : item.price}
					currency={item.currency}
				/>
				{onSale ? (
					<s className="text-muted-foreground text-xs">
						<CurrencyAmount
							amount={item.price}
							className="line-through"
							currency={item.currency}
						/>
					</s>
				) : null}
			</span>
		);
	}
	if (item.market.lowest !== null) {
		return (
			<span className={cn("flex items-center gap-1", className)}>
				<span className="text-muted-foreground text-xs">Market from</span>
				<CurrencyAmount amount={item.market.lowest} currency="credits" />
			</span>
		);
	}
	return null;
}
