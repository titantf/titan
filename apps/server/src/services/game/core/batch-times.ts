// Where the time of one `POST /events:batch` went, for the request's log line
// (#1459): the four steps of a batch and its slowest event. The slowest call in
// twenty takes nine times as long as the middle one, and the line only told
// how many events there were.

/** The steps in order: bind and lease, read stored rows, apply events, write back. */
export type BatchStep = "bind" | "events" | "finish" | "read";

/** Whole milliseconds. */
export interface BatchTimesView {
	slowest?: { ms: number; type: string };
	steps: Partial<Record<BatchStep, number>>;
}

export interface BatchTimes {
	/** An event was applied; `began` is its `performance.now()`. */
	event: (type: string, began: number) => void;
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
		event(type, began) {
			const ms = Math.round(now() - began);
			if (!slowest || ms > slowest.ms) {
				slowest = { ms, type };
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
