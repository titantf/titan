// A cart with items priced in gems (#233). The credits part is priced by
// ./voucher-checkout, with the voucher and the sales; gems are paid at their
// full price and never see either of them.
import {
	type OtherTotal,
	type ShopCurrency,
	shopAmountText,
} from "@hype/contracts/shop-currency";

import { CommerceError } from "./errors";
import type { Id, PurchaseLine } from "./purchase";
import { otherTotalsOf } from "./purchase-amounts";
import { assertOnSale, isOnSaleNow } from "./sale-window";
import type { ClientSession, ObjectId } from "./types";
import { priceCart, type TakenVoucher } from "./voucher-checkout";

interface PaidCart {
	/** The cart row of each line, in the same order. */
	cartIds: ObjectId[];
	lines: PurchaseLine[];
}

/** What the buyer saw before they pressed the button. */
export interface ShownCart {
	/** Gems; a currency that is not in here is not charged. */
	expectedOther?: readonly OtherTotal[];
	/** Credits (cents). */
	expectedTotal?: number;
}

export const isCreditLine = ({ currency }: { currency?: ShopCurrency }) =>
	currency === undefined || currency === "credits";

/** The lines that pass, with their cart rows. */
function part(
	{ cartIds, lines }: PaidCart,
	keep: (line: PurchaseLine) => boolean
): PaidCart {
	const kept = lines.map(keep);
	return {
		cartIds: cartIds.filter((_, i) => kept[i]),
		lines: lines.filter((_, i) => kept[i]),
	};
}

const byCurrency = (totals: readonly OtherTotal[]) =>
	new Map(totals.map(({ amount, currency }) => [currency, amount]));

/**
 * The gem items that can be paid now. As in `payableCart`, an item whose sale
 * ended stays in the cart; the checkout is refused when the buyer still saw it
 * in the total, or when they saw a lower one.
 */
function payableOthers(
	cart: PaidCart,
	shown: ShownCart["expectedOther"]
): PaidCart {
	const now = Date.now();
	const open = part(cart, ({ item }) => isOnSaleNow(item, now));
	const costs = otherTotalsOf(open.lines);
	const cost = byCurrency(costs);
	const seen = byCurrency(shown ?? []);
	const lost = otherTotalsOf(cart.lines).some(
		({ currency }) => (cost.get(currency) ?? 0) < (seen.get(currency) ?? 0)
	);
	if (lost && open.lines.length < cart.lines.length) {
		assertOnSale(
			cart.lines.map(({ item }) => item),
			now
		);
	}
	const more = costs.find(
		({ amount, currency }) => amount > (seen.get(currency) ?? 0)
	);
	if (more) {
		throw new CommerceError(
			409,
			"PRICE_CHANGED",
			`Your cart costs ${shopAmountText(more.currency, more.amount)} now. Nothing was charged.`,
			{ details: { currency: more.currency, otherTotals: costs } }
		);
	}
	return open;
}

/** What a checkout charges: the credit items first, then the others. */
export async function priceMixedCart(
	userId: Id,
	cart: PaidCart,
	{ expectedOther, expectedTotal }: ShownCart,
	session: ClientSession
): Promise<PaidCart & { taken: TakenVoucher | null }> {
	const others = part(cart, (line) => !isCreditLine(line));
	if (others.lines.length === 0) {
		return await priceCart(userId, cart, expectedTotal, session);
	}
	const open = payableOthers(others, expectedOther);
	const credits = part(cart, isCreditLine);
	// Nothing to pay in credits: no credit items, or only ones whose sale
	// ended, which the buyer did not see in the total either.
	const noCredits =
		open.lines.length > 0 &&
		(credits.lines.length === 0 ||
			(expectedTotal === 0 &&
				!credits.lines.some(({ item }) => isOnSaleNow(item))));
	if (noCredits) {
		return { ...open, taken: null };
	}
	if (credits.lines.length === 0) {
		assertOnSale(others.lines.map(({ item }) => item));
	}
	const { taken, ...paid } = await priceCart(
		userId,
		credits,
		expectedTotal,
		session
	);
	return {
		cartIds: [...paid.cartIds, ...open.cartIds],
		lines: [...paid.lines, ...open.lines],
		taken,
	};
}
