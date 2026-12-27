import type { ShopCurrency } from "@hype/contracts/shop-currency";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { Credits } from "@/components/core/num";

import type { Cart } from "./types";

/** A price in the item's own currency; credits when it names none (#233). */
export function ShopPrice({
	amount,
	currency = "credits",
}: {
	amount: number;
	currency?: ShopCurrency;
}) {
	return currency === "credits" ? (
		<Credits cents={amount} />
	) : (
		<CurrencyAmount amount={amount} currency={currency} />
	);
}

/** What the cart costs, currency by currency: "$12.50 + 200 gems". */
export function CartTotal({
	cart: { otherTotals = [], total },
}: {
	cart: Pick<Cart, "otherTotals" | "total">;
}) {
	const withCredits = total > 0 || otherTotals.length === 0;
	return (
		<>
			{withCredits ? <Credits cents={total} /> : null}
			{otherTotals.map(({ amount, currency }, index) => (
				<span className="inline-flex items-center gap-1" key={currency}>
					{withCredits || index > 0 ? <span>+</span> : null}
					<CurrencyAmount amount={amount} currency={currency} />
				</span>
			))}
		</>
	);
}
