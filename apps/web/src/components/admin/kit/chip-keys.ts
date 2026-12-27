/** What each key does to the place in the row; the ends join up. */
const MOVES: Record<string, (index: number, count: number) => number> = {
	ArrowDown: (index, count) => (index + 1) % count,
	ArrowLeft: (index, count) => (index - 1 + count) % count,
	ArrowRight: (index, count) => (index + 1) % count,
	ArrowUp: (index, count) => (index - 1 + count) % count,
	End: (_, count) => count - 1,
	Home: () => 0,
};

/**
 * The choice a key goes to in a row of `count` where `index` has the
 * keyboard, as in a row of native radio buttons. Null for any other key.
 */
export function chipForKey(
	key: string,
	index: number,
	count: number
): number | null {
	return MOVES[key]?.(index, count) ?? null;
}

/**
 * The one choice Tab stops at: the picked one, or the first while none is
 * picked, so a row never drops out of the Tab order.
 */
export function chipTabStop<T extends string>(
	options: readonly { value: T }[],
	value: string
): number {
	return Math.max(
		0,
		options.findIndex((option) => option.value === value)
	);
}
