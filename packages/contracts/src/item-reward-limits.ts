// Limits of item rewards (#1496), zod free so the browser can use them.
export const ITEM_REWARD_LIMITS = {
	/** Copies one author can have held for one contract or campaign. */
	heldMax: 250,
	/** Different items in one reward. */
	kindsMax: 5,
	/** Copies of one item that one player gets. */
	quantityMax: 100,
} as const;

/** How many players `available` copies pay when each gets `quantity`. */
export const playersPaidBy = (available: number, quantity: number): number =>
	quantity > 0 ? Math.floor(available / quantity) : 0;
