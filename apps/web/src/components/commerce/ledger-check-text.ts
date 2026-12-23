// What the staff ledger check says about a balance that does not match, with
// every number in full: "16.3K vs 16.3K, off by +0" reads as no difference
// (titan#1556).
import type { LedgerCheckFlag, LedgerCurrency } from "@hype/contracts/ledger";

import { formatCreditsFull, formatNumberFull } from "@/lib/format";

/** "$1,234.56" for credits, "16,312" for the others, never shortened. */
export const amountInFull = (
	currency: LedgerCurrency,
	value: number
): string =>
	currency === "credits" ? formatCreditsFull(value) : formatNumberFull(value);

const signed = (currency: LedgerCurrency, delta: number): string =>
	`${delta < 0 ? "−" : "+"}${amountInFull(currency, Math.abs(delta))}`;

/**
 * "16,312 vs 16,300 in the ledger, off by +12". When the rows do add up to
 * the balance and only the newest row holds another one, it says so.
 */
export function mismatchText({
	balance,
	currency,
	last,
	ledger,
}: Pick<LedgerCheckFlag, "balance" | "currency" | "last" | "ledger">): string {
	const has = amountInFull(currency, balance);
	if (balance === ledger && last !== null) {
		return `The rows add up to ${has}, but the newest row says the balance is ${amountInFull(currency, last)}`;
	}
	return `${has} vs ${amountInFull(currency, ledger)} in the ledger, off by ${signed(currency, balance - ledger)}`;
}
