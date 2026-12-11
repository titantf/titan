// Polling policy. Platform-free (bun-tested).

/**
 * Poll only while the screen is focused: a visited tab stays mounted and a
 * screen under another keeps its observers, and TanStack's interval would
 * otherwise keep firing for the whole foreground session.
 */
export const pollInterval = (ms: number, focused: boolean): number | false =>
	focused && ms > 0 ? ms : false;
