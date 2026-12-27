// The price of an item on sale, worked out in one place for the shop, the
// inventory, the staff tools and the game answers.

/** A sale is a fraction; it counts in steps of a ten-thousandth. */
const WHOLE = 10_000;

/**
 * What an item costs at `sale` (0 to 1): price x (1 - sale), a half rounded up.
 * Whole numbers only, the same sum as `Store_UnitPrice` of the titan-store
 * plugin: `45 * (1 - 0.3)` is 31.499999999999996, so the website asked for 31
 * where the game asked for 32.
 */
export function priceOnSale(price: number, sale: number): number {
	if (!(sale > 0)) {
		return price;
	}
	const keep = WHOLE - Math.round(sale * WHOLE);
	return Math.floor((price * keep + WHOLE / 2) / WHOLE);
}

const FULL_PRICE = /gift(?!apult|ing_man)|plus|cheatcode/i;

/**
 * Gift cards, Titan+ passes and cheat codes are always sold at the full price
 * (services/commerce/shop.ts). EXP packs do take a sale (#311).
 */
export const ignoresSale = (itemFunction: string): boolean =>
	FULL_PRICE.test(itemFunction);
