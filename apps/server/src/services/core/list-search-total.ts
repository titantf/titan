// Searched cursor lists (LFG parties, mystery boxes, trade offers, casino
// histories): the first page of a search also says how many rows match in
// all, so the site can say "12 mystery boxes match" while only the first page
// is loaded. Later pages and plain lists skip the count.

/**
 * Runs `rows` (one page) and, on the first page of a search, `count` (every
 * match) at the same time. `total` is spread into the response: `{}` when
 * there is no count.
 */
export async function searchedRows<R>(
	words: readonly string[],
	cursor: string | null | undefined,
	load: { count: () => PromiseLike<number>; rows: () => PromiseLike<R[]> }
): Promise<{ docs: R[]; total: { total?: number } }> {
	const counting = words.length > 0 && !cursor;
	const [docs, total] = await Promise.all([
		load.rows(),
		counting ? load.count() : undefined,
	]);
	return { docs, total: total === undefined ? {} : { total } };
}
