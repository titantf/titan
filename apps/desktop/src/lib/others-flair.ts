// The "Show other players' flair" setting (pages/settings.tsx), as on titan.tf
// (Settings, Customization): off, hats, frames and streak fire of others are
// not drawn, your own stay. Kept in this window's storage, like the theme: the
// website saves it per device too. The rule that hides them is the website's
// own (`othersOffRule`), drawn by components/others-flair-style.tsx.
import { useSyncExternalStore } from "react";

const STORAGE_KEY = "others-flair";

function readShown(): boolean {
	try {
		return localStorage.getItem(STORAGE_KEY) !== "off";
	} catch {
		return true;
	}
}

let shown = readShown();
const subscribers = new Set<() => void>();

function apply() {
	if (shown) {
		document.documentElement.removeAttribute("data-flair-others");
	} else {
		document.documentElement.setAttribute("data-flair-others", "off");
	}
}

/** Before the first render, so nothing shows for a moment. */
export const startOthersFlair = apply;

export function setOthersFlair(next: boolean) {
	shown = next;
	try {
		if (next) {
			localStorage.removeItem(STORAGE_KEY);
		} else {
			localStorage.setItem(STORAGE_KEY, "off");
		}
	} catch {
		// Not saved (storage unavailable); still applied.
	}
	apply();
	for (const fn of subscribers) {
		fn();
	}
}

function subscribe(fn: () => void) {
	subscribers.add(fn);
	return () => {
		subscribers.delete(fn);
	};
}

export const useOthersFlair = () =>
	useSyncExternalStore(subscribe, () => shown);
