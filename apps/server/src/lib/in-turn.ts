/**
 * Runs heavy reads one after another and returns their results in order, like
 * `Promise.all` for reads that must not run at the same time. For jobs that
 * read whole collections: all at once they fill the database's cache and
 * processors, and the small reads of players can wait behind them (#3041).
 * The first failure stops the rest.
 */
export async function inTurn<
	const T extends readonly (() => PromiseLike<unknown>)[],
>(reads: T): Promise<{ -readonly [K in keyof T]: Awaited<ReturnType<T[K]>> }> {
	const results: unknown[] = [];
	for (const read of reads) {
		// biome-ignore lint/performance/noAwaitInLoops: one read at a time is the point
		results.push(await read());
	}
	return results as { -readonly [K in keyof T]: Awaited<ReturnType<T[K]>> };
}
