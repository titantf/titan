"use client";

import type { StaffItemRow } from "@hype/contracts/staff-items";
import { cn } from "@hype/ui/lib/utils";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { CurrencyAmount } from "@/components/core/currency-amount";

import { askedPrice, percentLabel, stateInfo } from "./items-format";

/** Where the item stands for players: in the shop, on sale, hidden, retired. */
export function ItemStatePill({
	item,
	className,
}: {
	item: { sale: number; state: "shop" | "hidden" | "retired" };
	className?: string;
}) {
	const info = stateInfo(item);
	return (
		<StatusPill className={className} dot tone={info.tone}>
			{info.label}
		</StatusPill>
	);
}

/** The price, with the price before the sale struck through beside it. */
export function ItemPrice({
	item,
	className,
}: {
	item: Pick<
		StaffItemRow,
		"currency" | "currencyPrice" | "function" | "price" | "sale" | "salePrice"
	>;
	className?: string;
}) {
	const { sale, salePrice } = item;
	const { amount: price, currency } = askedPrice(item);
	if (price <= 0) {
		return (
			<span className={cn("text-muted-foreground", className)}>No price</span>
		);
	}
	if (sale <= 0) {
		return (
			<span className={cn("tabular-nums", className)}>
				<CurrencyAmount amount={price} currency={currency} />
			</span>
		);
	}
	return (
		<span className={cn("tabular-nums", className)}>
			<CurrencyAmount amount={salePrice} currency={currency} />{" "}
			<s className="text-muted-foreground text-xs">
				<CurrencyAmount
					amount={price}
					className="line-through"
					currency={currency}
				/>
			</s>
			<span className="sr-only"> ({percentLabel(sale)} off)</span>
		</span>
	);
}
