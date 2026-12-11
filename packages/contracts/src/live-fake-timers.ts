/**
 * Test helper: a manual clock implementing `LiveTimers`, so the live
 * connection and hint dispatcher can be driven step by step in bun tests
 * (contracts, native, desktop).
 */
import type { LiveTimers } from "./live-connection";

interface Scheduled {
	at: number;
	id: number;
	run: () => void;
}

export interface FakeTimers extends LiveTimers {
	/** Move the clock forward, running every timer that falls due on the way. */
	advance: (ms: number) => void;
	now: () => number;
	/** Timers not run or cleared yet. */
	readonly pending: number;
}

export function createFakeTimers(start = 0): FakeTimers {
	let clock = start;
	let nextId = 1;
	const queue = new Map<number, Scheduled>();

	return {
		advance(ms) {
			const until = clock + ms;
			for (;;) {
				const [due] = [...queue.values()]
					.filter((t) => t.at <= until)
					.sort((a, b) => a.at - b.at || a.id - b.id);
				if (!due) {
					break;
				}
				queue.delete(due.id);
				clock = due.at;
				due.run();
			}
			clock = until;
		},
		clear(handle) {
			queue.delete(handle as number);
		},
		now: () => clock,
		get pending() {
			return queue.size;
		},
		set(run, ms) {
			const id = nextId;
			nextId += 1;
			queue.set(id, { at: clock + Math.max(0, ms), id, run });
			return id;
		},
	};
}
