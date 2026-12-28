import type { WeaponSale } from "@hype/contracts/weapons/dex";
import type { Route } from "next";
import Link from "next/link";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { PANEL, PANEL_TITLE } from "@/components/item-catalog/panel";
import { QualityDot } from "@/components/items/item-image";
import { formatNumber } from "@/lib/format";

function SaleRow({ itemId, listed, lowest, name, rarity }: WeaponSale) {
	return (
		<li>
			<Link
				className="-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-sm transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				href={`/market/${itemId}` as Route}
			>
				<span className="min-w-0">
					<span className="flex items-center gap-1.5">
						<QualityDot quality={rarity} />
						<span className="wrap-anywhere min-w-0">{name}</span>
					</span>
					<span className="block text-muted-foreground text-xs tabular-nums">
						{rarity}, {formatNumber(listed)} for sale
					</span>
				</span>
				<span className="flex shrink-0 items-center gap-1 font-medium">
					<span className="font-normal text-muted-foreground">from</span>
					<CurrencyAmount amount={lowest} currency="credits" />
				</span>
			</Link>
		</li>
	);
}

/** Copies of the weapon that players sell, the cheapest first. */
export function SalePanel({ sales }: { sales: readonly WeaponSale[] }) {
	return (
		<section aria-labelledby="weapon-sale" className={PANEL}>
			<h2 className={PANEL_TITLE} id="weapon-sale">
				On the Market
			</h2>
			{sales.length > 0 ? (
				<ul className="mt-2 divide-y divide-border">
					{sales.map((sale) => (
						<SaleRow key={sale.itemId} {...sale} />
					))}
				</ul>
			) : (
				<p className="mt-3 text-muted-foreground text-sm">
					None for sale right now.
				</p>
			)}
		</section>
	);
}
