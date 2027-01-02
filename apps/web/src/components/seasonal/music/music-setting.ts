"use client";

import { useSyncExternalStore } from "react";

import { useLook } from "@/hooks/use-look";
import { usePrefersReducedMotion } from "@/hooks/use-seasonal-theme";

/**
 * The music switch, a copy per browser: "on", "off", or unset for the
 * default. A signed-in player's choice is on the account too
 * (lib/site-choices.ts, #668).
 */
export const MUSIC_STORAGE_KEY = "titan-music";

/** Marks the music toggles: a press on one turns music on or off itself. */
export const MUSIC_TOGGLE_ATTR = "data-music-toggle";

/**
 * Whether the holiday music should play. A choice the viewer made wins;
 * with none, it is on, except with the quiet look or reduced motion, which
 * ask for a calmer site.
 */
export function musicWanted(
	saved: string | null,
	calm: { quiet: boolean; reducedMotion: boolean }
): boolean {
	if (saved === "on") {
		return true;
	}
	if (saved === "off") {
		return false;
	}
	return !(calm.quiet || calm.reducedMotion);
}

const listeners = new Set<() => void>();
/** The choice for this page when storage is blocked. */
let memory: string | null = null;

function subscribe(listener: () => void) {
	listeners.add(listener);
	const onStorage = (event: StorageEvent) => {
		if (event.key === MUSIC_STORAGE_KEY) {
			listener();
		}
	};
	window.addEventListener("storage", onStorage);
	return () => {
		listeners.delete(listener);
		window.removeEventListener("storage", onStorage);
	};
}

function readSaved(): string | null {
	try {
		return localStorage.getItem(MUSIC_STORAGE_KEY);
	} catch {
		return null;
	}
}

/** What this browser was told: on, off, or null when nobody chose. */
export function readMusicChoice(): boolean | null {
	const saved = readSaved() ?? memory;
	return saved === "on" || saved === "off" ? saved === "on" : null;
}

function onOff(enabled: boolean | null): "off" | "on" | null {
	if (enabled === null) {
		return null;
	}
	return enabled ? "on" : "off";
}

/** Keeps the choice in this browser; null forgets it. */
export function setMusicEnabled(enabled: boolean | null) {
	const next = onOff(enabled);
	memory = null;
	try {
		if (next === null) {
			localStorage.removeItem(MUSIC_STORAGE_KEY);
		} else {
			localStorage.setItem(MUSIC_STORAGE_KEY, next);
		}
	} catch {
		// Storage blocked: the switch still works until the page reloads.
		memory = next;
	}
	for (const listener of listeners) {
		listener();
	}
}

/** The viewer's music switch, and a setter for this browser's copy. */
export function useMusicSetting(): [boolean, (enabled: boolean) => void] {
	const saved = useSyncExternalStore(
		subscribe,
		() => readSaved() ?? memory,
		() => "off"
	);
	const { look } = useLook();
	const reducedMotion = usePrefersReducedMotion();
	return [
		musicWanted(saved, { quiet: look.quiet, reducedMotion }),
		setMusicEnabled,
	];
}
