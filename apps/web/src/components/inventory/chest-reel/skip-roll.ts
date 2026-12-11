/**
 * "Skip the roll" is a per-browser choice for players who open many chests:
 * the result shows at once, without the reel. Kept in localStorage.
 */
const KEY = "titan.chests.skip-roll";

export function readSkipRoll(): boolean {
	try {
		return (
			typeof window !== "undefined" && window.localStorage.getItem(KEY) === "1"
		);
	} catch {
		// Storage can be blocked (private mode): the roll simply plays.
		return false;
	}
}

export function writeSkipRoll(skip: boolean): void {
	try {
		if (skip) {
			window.localStorage.setItem(KEY, "1");
		} else {
			window.localStorage.removeItem(KEY);
		}
	} catch {
		// Not saved; the choice still holds for this visit.
	}
}
