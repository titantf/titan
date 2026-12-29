/**
 * Code that loads on first use and is kept from then on. A load that failed
 * (no connection, or a page opened before a release) is not kept: the next use
 * asks again.
 */
export function keepLoaded<T>(load: () => Promise<T>): () => Promise<T> {
	let kept: Promise<T> | undefined;
	return () => {
		kept ??= load().catch((error: unknown) => {
			kept = undefined;
			throw error;
		});
		return kept;
	};
}
