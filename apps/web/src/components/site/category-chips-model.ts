/**
 * Which category chips show while the row is folded (shared by the shop and
 * the inventory, category-chips.tsx). Pure (bun-tested).
 */

/** Chips shown before "Show all": about one row on a laptop. */
export const CHIPS_FOLDED = 10;

/** Folding hides at least this many chips, or the row shows them all. */
const MIN_HIDDEN = 2;

/**
 * How many chips the folded row shows: the ones with items in them, about a
 * row of them at most when `fold` is on. Without counts every chip counts.
 */
export function foldAt(
	categories: readonly string[],
	counts: Readonly<Record<string, number>> | undefined,
	fold: boolean
): number {
	// "Any" always shows, also with nothing to list.
	const filled = categories.filter((c, at) => at === 0 || counts?.[c] !== 0);
	return fold ? Math.min(CHIPS_FOLDED, filled.length) : filled.length;
}

/** True when the row has enough chips to fold behind "Show all". */
export const chipsFold = (count: number, folded = CHIPS_FOLDED): boolean =>
	count >= folded + MIN_HIDDEN;

/**
 * The chips in view: every chip when open or too few to fold, otherwise
 * the first `folded`, plus the chosen one when it sits further along, so the
 * current category never hides behind "Show all".
 */
export function shownChips(
	categories: readonly string[],
	chosen: string,
	open: boolean,
	folded = CHIPS_FOLDED
): readonly string[] {
	if (open || !chipsFold(categories.length, folded)) {
		return categories;
	}
	const head = categories.slice(0, folded);
	return head.includes(chosen) || !categories.includes(chosen)
		? head
		: [...head, chosen];
}
