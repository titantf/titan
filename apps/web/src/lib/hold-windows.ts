import { useEffect, useSyncExternalStore } from "react";

// A page that is showing something in its own time (a draw that is still
// running, the setup of two-step sign-in) holds back the windows that open by
// themselves, such as the one for new items (components/notify/found-items.tsx).
// They open once it lets go.

let holds = 0;
const listeners = new Set<() => void>();

function change(by: number) {
	holds += by;
	for (const listener of listeners) {
		listener();
	}
}

/** Holds them back until the returned function is called. */
export function holdWindows(): () => void {
	let held = true;
	change(1);
	return () => {
		if (held) {
			held = false;
			change(-1);
		}
	};
}

/** Holds them back while `hold` is true, and `lingerMs` longer. */
export function useHoldWindows(hold: boolean, lingerMs = 0) {
	useEffect(() => {
		if (!hold) {
			return;
		}
		const letGo = holdWindows();
		return () => {
			window.setTimeout(letGo, lingerMs);
		};
	}, [hold, lingerMs]);
}

export const windowsHeld = () => holds > 0;

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function useWindowsHeld(): boolean {
	return useSyncExternalStore(subscribe, windowsHeld, () => false);
}
