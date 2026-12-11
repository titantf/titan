// Inventory presentation rules shared by the inventory and sell screens.
// Platform-free.

/** Favourited items cannot be listed (the server answers FAVOURITE). */
export const canList = (entry: { favourite: boolean }): boolean =>
	!entry.favourite;

/**
 * Inventory header counts. `maxSlots` is the number of EXTRA slots an
 * expander granted (default 0), not the capacity, so it is only mentioned
 * when there are some. `held` is the number of copies a game, a giveaway,
 * the lottery or a mystery box holds right now.
 */
export function inventoryCountsLabel(
	summary: { held: number; total: number },
	maxSlots: number,
	format: (n: number) => string = String
): string {
	const parts = [
		`${format(summary.total)} ${summary.total === 1 ? "item" : "items"}`,
	];
	if (maxSlots > 0) {
		parts.push(
			`${format(maxSlots)} extra ${maxSlots === 1 ? "slot" : "slots"}`
		);
	}
	parts.push(`${format(summary.held)} in games`);
	return parts.join(" · ");
}
