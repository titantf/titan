// Pull to refresh on the feed (pull-to-refresh.tsx): the numbers and the
// gesture test, kept apart so they can be tested without a browser. Same
// values as Update Night's feed (feed-sheet-spec-1211).

/** The spinner moves at this share of the finger's pace. */
export const PULL_RESISTANCE = 0.5;

/** The spinner never travels further than this, however far the finger goes. */
export const PULL_MAX = 80;

/** Let go past this distance (of the spinner, not the finger) to refresh. */
export const PULL_THRESHOLD = 64;

/** Under this many pixels of travel a touch is not yet a pull or a scroll. */
export const PULL_DECIDE_PX = 8;

/**
 * What a touch that started at the top of the page is, from how far the
 * finger has moved: too little to tell yet, a pull down, or something else
 * (a scroll up, or a sideways swipe through photos).
 */
export function pullIntent(dx: number, dy: number): "wait" | "pull" | "other" {
	if (Math.hypot(dx, dy) < PULL_DECIDE_PX) {
		return "wait";
	}
	return dy > 0 && dy >= Math.abs(dx) ? "pull" : "other";
}

/** How far the spinner sits for a finger moved `drag` pixels down. */
export function pullDistance(drag: number): number {
	if (drag <= 0) {
		return 0;
	}
	return Math.min(drag * PULL_RESISTANCE, PULL_MAX);
}

/** Whether letting go at this spinner distance refreshes the feed. */
export function pullReady(distance: number): boolean {
	return distance >= PULL_THRESHOLD;
}
