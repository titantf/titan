// Rows of the old site can hold several units of an item (`quantity` above 1);
// every new copy is a row of its own. The Marketplace lists such a row as one
// stack and says so. Paths that take exactly one copy leave it alone.

/** Error code of every refusal of an old stack. */
export const ITEM_STACK = "ITEM_STACK";

/** Filter part: only single copies (an imported row may have no quantity). */
export const NOT_STACK = { quantity: { $not: { $gt: 1 } } } as const;

/** True for a row that holds several units. */
export const isStack = (row: { quantity?: number | null }): boolean =>
	(row.quantity ?? 1) > 1;

/** "This is an old stack of 3. It cannot be sold as a single item." */
export const stackMessage = (
	row: { quantity?: number | null },
	action: string
): string =>
	`This is an old stack of ${row.quantity}. It cannot be ${action} as a single item.`;
