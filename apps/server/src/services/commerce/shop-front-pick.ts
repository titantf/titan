// The New shelf of the shop front page: which of the newest items it shows.
// Pure, so the rule is tested on its own.

/** Places at the start that never repeat a type (the first row). */
const FIRST_ROW = 6;
/** Items of one type on the whole shelf. */
const PER_TYPE = 2;

/**
 * Up to `max` of `items` (newest first): one item per type in the first row
 * and two per type on the shelf, so a batch of one kind does not fill it.
 */
export function mixNewest<T extends { type?: string | null }>(
	items: readonly T[],
	max: number
): T[] {
	const row: T[] = [];
	const more: T[] = [];
	const taken = new Map<string, number>();
	for (const item of items) {
		const type = item.type ?? "";
		const count = taken.get(type) ?? 0;
		if (count === 0 && row.length < FIRST_ROW) {
			row.push(item);
			taken.set(type, 1);
		} else if (count < PER_TYPE) {
			more.push(item);
			taken.set(type, count + 1);
		}
	}
	return [...row, ...more].slice(0, max);
}
