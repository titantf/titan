// One clock for every "Draw in 12m" and "3m ago". Platform-free (bun-tested).
//
// The React Compiler keeps what a component rendered until its inputs change,
// so a text that reads the time by itself stands still. The time is an input
// here: components read it with `useNow()` and pass it on.
import { focusManager } from "@tanstack/react-query";

export const CLOCK_TICK_MS = 30_000;

export function createClock(readTime: () => number = Date.now) {
	const listeners = new Set<() => void>();
	let now = readTime();
	let stop: (() => void) | null = null;

	const tick = () => {
		now = readTime();
		for (const listener of listeners) {
			listener();
		}
	};
	const start = () => {
		const timer = setInterval(tick, CLOCK_TICK_MS);
		// Timers stand still in the background: catch up on return.
		const offFocus = focusManager.subscribe((focused) => {
			if (focused) {
				tick();
			}
		});
		return () => {
			clearInterval(timer);
			offFocus();
		};
	};

	return {
		/** The same value between two ticks; never older than one tick. */
		read(): number {
			if (Math.abs(readTime() - now) >= CLOCK_TICK_MS) {
				now = readTime();
			}
			return now;
		},
		/** Runs only while something listens. */
		subscribe(listener: () => void): () => void {
			listeners.add(listener);
			stop ??= start();
			return () => {
				listeners.delete(listener);
				if (listeners.size === 0) {
					stop?.();
					stop = null;
				}
			};
		},
	};
}
