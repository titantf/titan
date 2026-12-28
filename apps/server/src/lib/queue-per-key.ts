/**
 * Work that must not run twice at once for the same key, such as changes of
 * one player's balance: `inQueue(key, run)` starts `run` when the calls before
 * it with that key have ended, well or badly. Other keys don't wait. For this
 * process only: the database still guards what must never go wrong.
 */
export function queuePerKey() {
	const last = new Map<string, Promise<void>>();
	return <T>(key: string, run: () => Promise<T>): Promise<T> => {
		const before = last.get(key);
		const result = before ? before.then(() => run()) : run();
		const ended: Promise<void> = result
			.then(
				() => undefined,
				() => undefined
			)
			.then(() => {
				if (last.get(key) === ended) {
					last.delete(key);
				}
			});
		last.set(key, ended);
		return result;
	};
}
