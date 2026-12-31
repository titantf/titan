// The finger that steers the sleigh. Free of React (sleigh-finger.test.ts).
import type { SleighFlight } from "./sleigh-loop";

export interface Finger {
	at: number;
	/** Where the finger came down. */
	down: { x: number; y: number };
	/** The run it came down in. */
	flight: SleighFlight;
	/** Where the sleigh was sent at the finger's last move. */
	from: { x: number; y: number };
	id: number;
	moved: boolean;
	x: number;
	y: number;
}

/**
 * The finger that steers this run, or null. The picture goes away with the end
 * of a run, so a finger that is still down then never reports that it left: it
 * must not count in the next run.
 */
export const steeringFinger = (
	finger: Finger | null,
	flight: SleighFlight
): Finger | null => (finger?.flight === flight ? finger : null);

/** What is left after the finger `id` is gone: another one goes on steering. */
export const withoutFinger = (
	finger: Finger | null,
	id: number
): Finger | null => (finger?.id === id ? null : finger);
