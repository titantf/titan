/** Goes out on the window before anybody hears of a Back or a Forward. */
const STEP = "titan:step";

/** A step of the tab through its history. */
export interface HistoryStep {
	/** What the entry holds that the tab is on now. */
	state: unknown;
}

/**
 * Tells who asked with `hearBackFirst` of every Back and Forward, before
 * anybody else. The browser calls what listens to `popstate` on the window in
 * the order it was added, "capture" or not. Next's router is there before any
 * page: whoever listens later finds the other page drawn already. So this runs
 * before React does (src/instrumentation-client.ts).
 */
export function startBackFirst(tab: EventTarget) {
	tab.addEventListener("popstate", (event) => {
		const step = new CustomEvent<HistoryStep>(STEP, {
			cancelable: true,
			detail: { state: "state" in event ? event.state : null },
		});
		if (!tab.dispatchEvent(step)) {
			event.stopImmediatePropagation();
		}
	});
}

/**
 * `takes` hears of a Back or a Forward before the router. Its true means that
 * nobody else hears of that step. Returns what ends it.
 */
export function hearBackFirst(
	tab: EventTarget,
	takes: (step: HistoryStep) => boolean
): () => void {
	const listener = (event: Event) => {
		if (takes((event as CustomEvent<HistoryStep>).detail)) {
			event.preventDefault();
			event.stopImmediatePropagation();
		}
	};
	tab.addEventListener(STEP, listener);
	return () => tab.removeEventListener(STEP, listener);
}
