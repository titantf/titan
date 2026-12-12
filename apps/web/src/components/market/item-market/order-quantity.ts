import { BUY_ORDER_MAX_QUANTITY } from "@hype/contracts/market-exchange-limits";

/** What the buy-order quantity box says while its value cannot be ordered. */
export const ORDER_QUANTITY_HINT = `Enter a whole number from 1 to ${BUY_ORDER_MAX_QUANTITY}.`;

/** Plain digits only, so "1e2" or "0x10" are not read as 100 or 16. */
const DIGITS = /^\d+$/u;

/**
 * The quantity typed into the buy-order box, or null unless it is a whole
 * number from 1 to BUY_ORDER_MAX_QUANTITY. Never NaN: empty, decimal,
 * exponent, hex and out-of-range input all come back as null, so the dialog
 * can say so.
 */
export function orderQuantity(input: string): number | null {
	const text = input.trim();
	if (!DIGITS.test(text)) {
		return null;
	}
	const count = Number(text);
	return Number.isInteger(count) &&
		count >= 1 &&
		count <= BUY_ORDER_MAX_QUANTITY
		? count
		: null;
}
