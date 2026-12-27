/** The server ends a round at its time: a moment later the result is there. */
export const RESULT_AFTER_MS = 400;
export const ASK_AGAIN_MS = 1500;

/** What is read of `document`; a test gives its own. */
export interface PageView {
	addEventListener: (type: "visibilitychange", run: () => void) => void;
	readonly hidden: boolean;
	removeEventListener: (type: "visibilitychange", run: () => void) => void;
}

/**
 * Asks for the table once when the round's time is up. A hidden page asks for
 * nothing: every answer brings the next time, so it would go on for as long as
 * others play, and no sound of the table plays in a hidden tab. Shown again it
 * waits for what is left, or asks at once when the time ran out meanwhile.
 * Returns how to stop it.
 */
export function askWhenOver({
	ask,
	left,
	page = document,
}: {
	/** `cancelRefetch: false` joins a question that is already on its way. */
	ask: (options?: { cancelRefetch: boolean }) => unknown;
	/** Milliseconds until the round's time is up, below 0 after it. */
	left: () => number;
	page?: PageView;
}): () => void {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const onView = () => {
		clearTimeout(timer);
		if (page.hidden) {
			return;
		}
		const wait = left() + RESULT_AFTER_MS;
		// Not in this moment: the live layer may ask on its return as well.
		timer =
			wait > 0
				? setTimeout(() => ask(), wait)
				: setTimeout(() => ask({ cancelRefetch: false }), 0);
	};
	if (!page.hidden) {
		const now = left();
		timer = setTimeout(
			() => ask(),
			now > 0 ? now + RESULT_AFTER_MS : ASK_AGAIN_MS
		);
	}
	page.addEventListener("visibilitychange", onView);
	return () => {
		clearTimeout(timer);
		page.removeEventListener("visibilitychange", onView);
	};
}
