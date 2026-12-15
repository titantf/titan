// Work spread over the browser's idle time, a few milliseconds a slice, so
// a long job (freeing a map, sending its textures to the GPU) never holds a
// frame up. Jobs run in order; one job is the smallest piece that runs.

interface Deadline {
	timeRemaining: () => number;
}

/** Longest stretch of jobs in one slice, in milliseconds. */
const BUDGET_MS = 6;
/** A slice runs within this many milliseconds even when the page is busy. */
const LATEST_MS = 250;

function onIdle(run: (deadline: Deadline) => void) {
	if (typeof requestIdleCallback === "function") {
		requestIdleCallback(run, { timeout: LATEST_MS });
		return;
	}
	setTimeout(() => {
		const start = performance.now();
		run({
			timeRemaining: () => Math.max(0, BUDGET_MS - (performance.now() - start)),
		});
	}, 16);
}

/** Runs the jobs a slice at a time, `most` of them a slice at the most
 * (one for jobs whose cost the page cannot see, such as a texture the GPU
 * takes in later); resolves once the last has run. */
export function runInSlices(
	jobs: Iterable<() => void>,
	most = Number.POSITIVE_INFINITY
): Promise<void> {
	const list = [...jobs];
	let at = 0;
	return new Promise((resolve) => {
		if (list.length === 0) {
			resolve();
			return;
		}
		const slice = (deadline: Deadline) => {
			const room = Math.min(BUDGET_MS, Math.max(1, deadline.timeRemaining()));
			const end = performance.now() + room;
			let ran = 0;
			do {
				try {
					(list[at] as () => void)();
				} catch {
					// One job failing (a texture already gone) leaves the rest to run.
				}
				at += 1;
				ran += 1;
			} while (at < list.length && ran < most && performance.now() < end);
			if (at < list.length) {
				onIdle(slice);
			} else {
				resolve();
			}
		};
		onIdle(slice);
	});
}
