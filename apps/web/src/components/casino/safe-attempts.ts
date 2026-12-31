// The codes tried on the open safe, as the page collects them (unit-tested).
import type { SafeAttempt } from "./types";

/** How many of the newest codes one read brings. */
export const ATTEMPTS_READ = 30;
/** The page keeps this many. */
const ATTEMPTS_KEPT = 50;

/**
 * Put the codes of the latest read before the ones already shown. A full read
 * may have left out codes in between (a large batch, or a tab that was in the
 * background): the list then starts again from it, so no row is missing.
 */
export function mergeAttempts(
	shown: readonly SafeAttempt[],
	read: readonly SafeAttempt[]
): SafeAttempt[] {
	const seen = new Set(shown.map(({ id }) => id));
	const fresh = read.filter(({ id }) => !seen.has(id));
	if (fresh.length >= ATTEMPTS_READ) {
		return fresh;
	}
	return [...fresh, ...shown].slice(0, ATTEMPTS_KEPT);
}

/** True when the safe had more codes than the page can show. */
export const isCut = (shown: number, total: number): boolean =>
	shown >= ATTEMPTS_READ && total > shown;
