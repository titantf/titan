import { type HistoryStep, hearBackFirst } from "@/lib/back-first";

/** What this needs of `window`. */
interface GuardedTab extends EventTarget {
	readonly history: Pick<History, "go">;
	readonly location: Pick<Location, "pathname">;
	/** Knows where in the history the tab is. Older browsers do not have it. */
	readonly navigation?: EventTarget & {
		readonly currentEntry: { readonly index: number } | null;
	};
}

const placeOf = (tab: GuardedTab) =>
	tab.navigation?.currentEntry?.index ?? null;

/**
 * Asks before Back or Forward leaves the page that is open now. The address
 * has changed by the time a page hears of it, so the step is undone at once and
 * the router never hears of it (as the route dialog does for its drafts):
 * nothing is added to the history. `ask` gets the steps to go when the answer
 * is to leave. A step that stays on the page, such as one that closes a drawer
 * or changes the filters, goes through. Returns what ends it.
 */
export function askOnBack(
	tab: GuardedTab,
	ask: (steps: number) => void
): () => void {
	const page = tab.location.pathname;
	let place = placeOf(tab);
	let isReturning = false;

	const takes = ({ state }: HistoryStep) => {
		const now = placeOf(tab);
		const hasMoved = now === null || now !== place;
		// An entry without a state is one Next leaves the page alone on.
		if (tab.location.pathname === page || !hasMoved || !state) {
			const wasReturning = isReturning;
			isReturning = false;
			place = now;
			return wasReturning;
		}
		isReturning = true;
		// Without a place to compare it is Back, by far the most common.
		const steps = now === null || place === null ? -1 : now - place;
		tab.history.go(-steps);
		ask(steps);
		return true;
	};
	// A drawer or a dialog over the page adds an entry of its own. A rewritten
	// address ("replace") is the same place, also when the router does it.
	const onEntry = (event: Event) => {
		if ("navigationType" in event && event.navigationType === "push") {
			place = placeOf(tab);
		}
	};

	const stopHearing = hearBackFirst(tab, takes);
	tab.navigation?.addEventListener("currententrychange", onEntry);
	return () => {
		stopHearing();
		tab.navigation?.removeEventListener("currententrychange", onEntry);
	};
}
