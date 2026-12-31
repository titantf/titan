// Where the time of one `POST /events:batch` went, for the request's log line
// (#1459): the four steps of a batch and its slowest event. The slowest call in
// twenty takes nine times as long as the middle one, and the line only told
// how many events there were. The slowest event also says where its own time
// went: a `counters.delta` runs a handler per prefix, one after another.

/** The steps in order: bind and lease, read stored rows, apply events, write back. */
export type BatchStep = "bind" | "events" | "finish" | "read";

/** Whole milliseconds. */
export interface BatchTimesView {
	slowest?: { ms: number; parts?: Record<string, number>; type: string };
	steps: Partial<Record<BatchStep, number>>;
}

/** Shorter parts are left out of the log line. */
const PART_MIN_MS = 5;

/** Where the time of one event went. */
export interface EventParts {
	/** The part `name` ran since `began` (a `performance.now()`). */
	add: (name: string, began: number) => void;
	/** The transaction started (again, after a write conflict). */
	run: () => void;
	/** Whole ms per part, and `runs` when the transaction ran more than once. */
	view: () => Record<string, number>;
}

/** A part that runs more than once (a repeated transaction) is added up. */
export function createEventParts(
	now: () => number = () => performance.now()
): EventParts {
	const parts = new Map<string, number>();
	let runs = 0;
	return {
		add(name, began) {
			parts.set(name, (parts.get(name) ?? 0) + now() - began);
		},
		run() {
			runs += 1;
		},
		view() {
			const view: Record<string, number> = {};
			for (const [name, ms] of parts) {
				if (ms >= PART_MIN_MS) {
					view[name] = Math.round(ms);
				}
			}
			return runs > 1 ? { ...view, runs } : view;
		},
	};
}

/** How often a stall watch looks at the clock. */
const WATCH_TICK_MS = 10;

export interface StallWatch {
	/** Ends the watch; the longest stall in whole ms. */
	stop: () => number;
}

/**
 * Watches for the longest time the process was held up by one piece of work.
 * Every step of a slow batch is slow at once (#1459): with a long stall the
 * process itself was busy, without one the batch waited for the database.
 * Stop it always: its timer runs until then.
 */
export function watchStalls(
	now: () => number = () => performance.now()
): StallWatch {
	let last = now();
	let longest = 0;
	const look = () => {
		const at = now();
		longest = Math.max(longest, at - last - WATCH_TICK_MS);
		last = at;
	};
	const timer = setInterval(look, WATCH_TICK_MS);
	return {
		stop() {
			clearInterval(timer);
			look();
			return Math.round(longest);
		},
	};
}

export interface BatchTimes {
	/** An event was applied; `began` is its `performance.now()`. */
	event: (type: string, began: number, parts?: EventParts) => void;
	/** The step that ran since the last call is over. */
	step: (name: BatchStep) => void;
	view: () => BatchTimesView;
}

export function createBatchTimes(
	now: () => number = () => performance.now()
): BatchTimes {
	const steps: BatchTimesView["steps"] = {};
	let slowest: BatchTimesView["slowest"];
	let since = now();
	return {
		event(type, began, parts) {
			const ms = Math.round(now() - began);
			if (!slowest || ms > slowest.ms) {
				const view = parts?.view() ?? {};
				slowest =
					Object.keys(view).length > 0
						? { ms, parts: view, type }
						: { ms, type };
			}
		},
		step(name) {
			const at = now();
			steps[name] = Math.round(at - since);
			since = at;
		},
		view: () => ({ ...(slowest ? { slowest } : {}), steps }),
	};
}
