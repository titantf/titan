// The order the mine's requests go out in. Pure (bun-tested).

export interface SendLine {
	/** Runs after everything before it has its answer. */
	after: <T>(run: () => Promise<T>) => Promise<T>;
	/**
	 * Runs at once: the page may be gone before the line gets to it. What comes
	 * after it still waits for it.
	 */
	now: <T>(run: () => Promise<T>) => Promise<T>;
}

export function sendLine(): SendLine {
	let line: Promise<unknown> = Promise.resolve();
	return {
		after: (run) => {
			const next = line.then(run);
			line = next.catch(() => undefined);
			return next;
		},
		now: (run) => {
			const sent = run();
			line = Promise.allSettled([line, sent]);
			return sent;
		},
	};
}
