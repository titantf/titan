/** What the two clocks of a browser say at one moment (ms). */
export interface ClockReading {
	/** `performance.now()`: never set by hand, but may stand still in sleep. */
	steady: number;
	/** `Date.now()`: goes on while the device sleeps. */
	wall: number;
}

export const readClocks = (): ClockReading => ({
	steady: performance.now(),
	wall: Date.now(),
});

/**
 * Whole seconds (in ms) between two readings. The larger of the two clocks
 * counts: a countdown that is late would show time that is over.
 */
export const elapsedMs = (from: ClockReading, to: ClockReading): number =>
	Math.round(Math.max(to.steady - from.steady, to.wall - from.wall) / 1000) *
	1000;
