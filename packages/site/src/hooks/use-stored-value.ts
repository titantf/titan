"use client";

import { useCallback, useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
/** Values written while storage is unavailable (private mode): this page view only. */
const memory = new Map<string, string | null>();

function subscribe(listener: () => void) {
	listeners.add(listener);
	// Another tab changed it.
	window.addEventListener("storage", listener);
	return () => {
		listeners.delete(listener);
		window.removeEventListener("storage", listener);
	};
}

function read(key: string | null): string | null {
	if (key === null) {
		return null;
	}
	if (memory.has(key)) {
		return memory.get(key) ?? null;
	}
	try {
		return window.localStorage.getItem(key);
	} catch {
		return null;
	}
}

function write(key: string | null, value: string | null) {
	if (key === null) {
		return;
	}
	try {
		if (value === null) {
			window.localStorage.removeItem(key);
		} else {
			window.localStorage.setItem(key, value);
		}
		memory.delete(key);
	} catch {
		memory.set(key, value);
	}
	for (const listener of listeners) {
		listener();
	}
}

const onServer = () => null;

/**
 * One localStorage string, shared by every component that reads the same
 * key and kept in step across tabs. Null on the server and until set, so
 * the first paint matches the server HTML. While `key` is null (not known yet)
 * there is no value, and setting one does nothing.
 */
export function useStoredValue(
	key: string | null
): [string | null, (value: string | null) => void] {
	const value = useSyncExternalStore(subscribe, () => read(key), onServer);
	const set = useCallback((next: string | null) => write(key, next), [key]);
	return [value, set];
}
