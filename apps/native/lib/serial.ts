// Small async helpers. Platform-free (bun-tested).

/**
 * Run async tasks one at a time, in call order (a failing task does not
 * block the next). Used where two overlapping calls would race on shared
 * state, e.g. scheduling a local reminder and recording its id.
 */
export function createSerialQueue() {
	let tail: Promise<unknown> = Promise.resolve();
	return function run<T>(task: () => Promise<T>): Promise<T> {
		const result = tail.then(task, task);
		tail = result.catch(() => undefined);
		return result;
	};
}

/**
 * Tells the second tap of a double tap: true when the last call was for the
 * same `key`, less than `ms` ago.
 */
export function createRepeatCheck(ms: number) {
	let last = { at: Number.NEGATIVE_INFINITY, key: "" };
	return (key: string, now = Date.now()): boolean => {
		if (key === last.key && Math.abs(now - last.at) < ms) {
			return true;
		}
		last = { at: now, key };
		return false;
	};
}

/**
 * Call `fn` once, `ms` after the last of a burst of calls, with the last
 * arguments (e.g. one PATCH after the user stops tapping a stepper).
 */
export function debounce<A extends unknown[]>(
	fn: (...args: A) => void,
	ms: number
): ((...args: A) => void) & { cancel: () => void; flush: () => void } {
	let timer: ReturnType<typeof setTimeout> | null = null;
	let pending: A | null = null;
	const fire = () => {
		timer = null;
		const args = pending;
		pending = null;
		if (args) {
			fn(...args);
		}
	};
	const debounced = (...args: A) => {
		pending = args;
		if (timer) {
			clearTimeout(timer);
		}
		timer = setTimeout(fire, ms);
	};
	debounced.cancel = () => {
		if (timer) {
			clearTimeout(timer);
		}
		timer = null;
		pending = null;
	};
	debounced.flush = () => {
		if (timer) {
			clearTimeout(timer);
		}
		fire();
	};
	return debounced;
}
