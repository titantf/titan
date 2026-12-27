// What a purchase costs in each currency (#233). A cart can hold items priced
// in credits and gems: each currency is one debit, and both run in the
// purchase's transaction, so it is everything or nothing.
import {
	type OtherTotal,
	SHOP_CURRENCIES,
	type ShopCurrency,
} from "@hype/contracts/shop-currency";
import { type Currency, debit } from "@hype/db/lib/wallet";

import { saleCents } from "./creator-sales";
import type { PurchaseLine } from "./purchase";
import type { ClientSession, ObjectId } from "./types";
import type { CommerceProfile } from "./users";

export interface PaidAmount {
	amount: number;
	currency: ShopCurrency;
}

/**
 * The amounts of these lines, credits first. The first one is the purchase's
 * own `currency` and `total`; it is 0 when everything is free.
 */
export function paidAmounts(
	lines: readonly Pick<PurchaseLine, "currency" | "price">[],
	/** The currency of a line that names none. */
	fallback: ShopCurrency
): [PaidAmount, ...PaidAmount[]] {
	const totals = new Map<ShopCurrency, number>();
	for (const { currency = fallback, price } of lines) {
		totals.set(currency, (totals.get(currency) ?? 0) + price);
	}
	const paid = SHOP_CURRENCIES.map((currency) => ({
		amount: totals.get(currency) ?? 0,
		currency,
	})).filter(({ amount }) => amount > 0);
	const [first = { amount: 0, currency: fallback }, ...rest] = paid;
	return [first, ...rest];
}

/** The amounts of these lines in gems. */
export const otherTotalsOf = (
	lines: readonly Pick<PurchaseLine, "currency" | "price">[]
): OtherTotal[] =>
	paidAmounts(lines, "credits").flatMap(({ amount, currency }) =>
		currency === "credits" ? [] : [{ amount, currency }]
	);

/**
 * What a delivered copy records as paid in credits, the cap of its buy-back:
 * 0 for a shop item paid in another currency, nothing for the gift shop's.
 */
export function paidCents(
	{ currency, price }: Pick<PurchaseLine, "currency" | "price">,
	fallback: ShopCurrency
): number | undefined {
	if (currency === undefined) {
		return fallback === "credits" ? price : undefined;
	}
	return currency === "credits" ? price : 0;
}

/** Who gives credits away with a gift: the buyer who pays with them (#1716). */
export const creditGivers = (
	buyer: CommerceProfile,
	paid: readonly PaidAmount[]
): CommerceProfile[] =>
	paid.some(({ amount, currency }) => currency === "credits" && amount > 0)
		? [buyer]
		: [];

/** Take every amount from the buyer, one ledger row per currency. */
export async function chargeAmounts(
	userId: ObjectId | string,
	paid: readonly PaidAmount[],
	entry: {
		meta: Record<string, unknown>;
		reason: string;
		ref: { id: ObjectId; type: string };
		session: ClientSession;
	}
): Promise<void> {
	for (const { amount, currency } of paid) {
		if (amount > 0) {
			// biome-ignore lint/performance/noAwaitInLoops: writes share one transaction session
			await debit(userId, currency as Currency, amount, entry);
		}
	}
}

/** The credits a creator's share is counted from. */
export const creatorCents = (paid: readonly PaidAmount[]): number =>
	paid.reduce(
		(sum, { amount, currency }) => sum + saleCents({ currency, total: amount }),
		0
	);
