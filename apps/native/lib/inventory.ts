// Inventory presentation rules shared by the inventory and sell screens.
// Platform-free.

/** Favourited items cannot be listed (the server answers FAVOURITE). */
export const canList = (entry: { favourite: boolean }): boolean =>
	!entry.favourite;

/**
 * Inventory header counts. The backpack has no size limit (`owner.maxSlots`
 * now counts market shelves, see SHELF_RULES), so only items and the copies
 * a game, a giveaway, the lottery or a mystery box holds right now.
 */
export function inventoryCountsLabel(
	summary: { held: number; total: number },
	format: (n: number) => string = String
): string {
	return [
		`${format(summary.total)} ${summary.total === 1 ? "item" : "items"}`,
		`${format(summary.held)} in games`,
	].join(" · ");
}
