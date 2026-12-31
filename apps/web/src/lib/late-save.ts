/**
 * A save that waits a moment, so edits in quick succession go out once: the
 * last one counts. `flush` sends the waiting save at once, for a page that is
 * being left before its time is up.
 */
export function lateSave(delayMs: number) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let waiting: (() => void) | null = null;
	const flush = () => {
		clearTimeout(timer);
		const save = waiting;
		waiting = null;
		save?.();
	};
	return {
		flush,
		later: (save: () => void) => {
			waiting = save;
			clearTimeout(timer);
			timer = setTimeout(flush, delayMs);
		},
	};
}
