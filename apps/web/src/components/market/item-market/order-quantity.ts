import { BUY_ORDER_MAX_QUANTITY } from "@hype/contracts/market-exchange-limits";

/** What the buy-order quantity box says while its value cannot be ordered. */
export const ORDER_QUANTITY_HINT = `Enter a whole number from 1 to ${BUY_ORDER_MAX_QUANTITY}.`;

/**
 * The quantity typed into the buy-order box, or null unless it is a whole
 * number from 1 to BUY_ORDER_MAX_QUANTITY. Never NaN: empty, decimal and
 * out-of-range input all come back as null, so the dialog can say so.
 */
export function orderQuantity(input: string): number | null {
	if (input.trim() === "") {
		return null;
	}
	const count = Number(input);
	return Number.isInteger(count) &&
		count >= 1 &&
		count <= BUY_ORDER_MAX_QUANTITY
		? count
		: null;
}
