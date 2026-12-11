// The sound mute setting (lib/sfx.ts): the visitor's choice in localStorage,
// else muted while the system asks for reduced motion or less data, shared
// by every tab and the settings toggle.
import { useSyncExternalStore } from "react";

// ---------------------------------------------------------------------------
// Mute setting
// ---------------------------------------------------------------------------

const STORAGE_KEY = "hype:sfx";
const listeners = new Set<() => void>();

function storage(): Storage | null {
	try {
		return globalThis.localStorage ?? null;
	} catch {
		return null;
	}
}

function readChoice(): "on" | "off" | null {
	try {
		const value = storage()?.getItem(STORAGE_KEY);
		return value === "on" || value === "off" ? value : null;
	} catch {
		return null;
	}
}

function quietLook(): boolean {
	return (
		typeof document !== "undefined" &&
		"quiet" in document.documentElement.dataset
	);
}

/** Muted when the viewer turned sounds off, or by default in the Quiet look. */
export function isSfxMuted(): boolean {
	const choice = readChoice();
	if (choice) {
		return choice === "off";
	}
	return quietLook();
}

function notify() {
	for (const listener of listeners) {
		listener();
	}
}

/** Saves the choice on this device and tells every subscriber. */
export function setSfxMuted(muted: boolean): void {
	try {
		storage()?.setItem(STORAGE_KEY, muted ? "off" : "on");
	} catch {
		// Private mode or full storage: the choice just will not stick.
	}
	notify();
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	if (listeners.size === 1 && typeof window !== "undefined") {
		startWatching();
	}
	return () => {
		listeners.delete(listener);
		if (listeners.size === 0) {
			stopWatching();
		}
	};
}

let stopWatching: () => void = () => undefined;

/** Other tabs changing the choice, and the Quiet look turning on or off. */
function startWatching() {
	const onStorage = (event: StorageEvent) => {
		if (event.key === null || event.key === STORAGE_KEY) {
			notify();
		}
	};
	window.addEventListener("storage", onStorage);
	let observer: MutationObserver | null = null;
	if (typeof MutationObserver !== "undefined") {
		observer = new MutationObserver(notify);
		observer.observe(document.documentElement, {
			attributeFilter: ["data-quiet"],
			attributes: true,
		});
	}
	stopWatching = () => {
		window.removeEventListener("storage", onStorage);
		observer?.disconnect();
		stopWatching = () => undefined;
	};
}

const serverMuted = () => false;

/** Live mute state and its setter, for toggles. */
export function useSfxMuted(): [
	muted: boolean,
	setMuted: (m: boolean) => void,
] {
	const muted = useSyncExternalStore(subscribe, isSfxMuted, serverMuted);
	return [muted, setSfxMuted];
}
