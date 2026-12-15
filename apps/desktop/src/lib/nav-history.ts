// Page history for Back and Forward (the right-click menu, Alt+Left/Right in
// the webview). Each page change pushes `#page` with its place in the session
// (`idx`), so a popstate tells whether there is anything further back or
// forward. The window never reloads, so the session is this one document.
import { useSyncExternalStore } from "react";

interface HistoryPlace {
	canGoBack: boolean;
	canGoForward: boolean;
}

let place: HistoryPlace = { canGoBack: false, canGoForward: false };
/** Highest `idx` pushed in this session: going back leaves it ahead. */
let furthest = 0;
const listeners = new Set<() => void>();

function stateIdx(): number {
	const idx = (window.history.state as { idx?: unknown } | null)?.idx;
	return typeof idx === "number" ? idx : 0;
}

function publish() {
	const idx = stateIdx();
	place = { canGoBack: idx > 0, canGoForward: idx < furthest };
	for (const notify of listeners) {
		notify();
	}
}

/** Marks the first entry of the session (call once, before the first push). */
export function startHistory(hash: string) {
	window.history.replaceState({ idx: 0 }, "", `#${hash}`);
	furthest = 0;
	publish();
	window.addEventListener("popstate", publish);
}

/** A new page: one history entry, and nothing to go forward to any more. */
export function pushPage(hash: string) {
	if (window.location.hash === `#${hash}`) {
		return;
	}
	const idx = stateIdx() + 1;
	window.history.pushState({ idx }, "", `#${hash}`);
	furthest = idx;
	publish();
}

export const goBack = () => window.history.back();
export const goForward = () => window.history.forward();

const subscribe = (notify: () => void) => {
	listeners.add(notify);
	return () => listeners.delete(notify);
};

export const useHistoryPlace = () =>
	useSyncExternalStore(subscribe, () => place);
