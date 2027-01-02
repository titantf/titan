// When a post counts as read: in sight for a second, in a window the reader
// can see. Views (post-view-tracker.tsx) and the place in the feed
// (use-feed-places.ts, #6991) go by the same rule.

/** How long a card must stay on screen to count. */
export const DWELL_MS = 1000;
export const DWELL_THRESHOLDS = [0, 0.25, 0.5, 0.75, 1];

/** Half the card shows, or for a tall one, it fills half the screen. */
export const inSight = (entry: IntersectionObserverEntry): boolean =>
	entry.intersectionRatio >= 0.5 ||
	entry.intersectionRect.height >=
		(entry.rootBounds?.height ?? window.innerHeight) / 2;

/** Calls `onRead` whenever a watched element was in sight for that long. */
export function watchDwell(onRead: (el: HTMLElement) => void) {
	/** What is in sight, with its timer. */
	const timers = new Map<Element, number>();
	const wait = (el: Element) => {
		window.clearTimeout(timers.get(el));
		timers.set(
			el,
			document.hidden
				? 0
				: window.setTimeout(onRead, DWELL_MS, el as HTMLElement)
		);
	};
	const forget = (el: Element) => {
		window.clearTimeout(timers.get(el));
		timers.delete(el);
	};
	const observer = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				if (!inSight(entry)) {
					forget(entry.target);
				} else if (!timers.has(entry.target)) {
					wait(entry.target);
				}
			}
		},
		{ threshold: DWELL_THRESHOLDS }
	);
	const onVisible = () => {
		for (const el of timers.keys()) {
			wait(el);
		}
	};
	document.addEventListener("visibilitychange", onVisible);
	return {
		stop: () => {
			observer.disconnect();
			document.removeEventListener("visibilitychange", onVisible);
			for (const el of timers.keys()) {
				forget(el);
			}
		},
		/** Returns the way to stop watching the element. */
		watch: (el: HTMLElement) => {
			observer.observe(el);
			return () => {
				observer.unobserve(el);
				forget(el);
			};
		},
	};
}
