"use client";

import { useSyncExternalStore } from "react";

import { useLook } from "@/hooks/use-look";
import type { Season } from "@/lib/seasonal-theme";
import { isSeason, SNOW_STORAGE_KEY } from "@/lib/seasonal-theme";

/* The season: `data-season` on <html> is the source of truth. */

function subscribeSeason(listener: () => void) {
	const observer = new MutationObserver(listener);
	observer.observe(document.documentElement, {
		attributeFilter: ["data-season"],
		attributes: true,
	});
	return () => observer.disconnect();
}

const readSeason = () => document.documentElement.dataset.season ?? "";
// Seasonal pieces render after hydration, so the server HTML stays the same
// for every visitor whatever the date.
const serverSeason = () => "";

/** The season on <html>, or null. */
export function useSeason(): Season | null {
	const value = useSyncExternalStore(subscribeSeason, readSeason, serverSeason);
	return isSeason(value) ? value : null;
}

/* The snow switch, per device in localStorage. */

const snowListeners = new Set<() => void>();

function subscribeSnow(listener: () => void) {
	snowListeners.add(listener);
	const onStorage = (event: StorageEvent) => {
		if (event.key === SNOW_STORAGE_KEY) {
			listener();
		}
	};
	window.addEventListener("storage", onStorage);
	return () => {
		snowListeners.delete(listener);
		window.removeEventListener("storage", onStorage);
	};
}

function readSnow(): boolean {
	try {
		return localStorage.getItem(SNOW_STORAGE_KEY) !== "off";
	} catch {
		return true;
	}
}

export function setSnowEnabled(enabled: boolean) {
	try {
		if (enabled) {
			localStorage.removeItem(SNOW_STORAGE_KEY);
		} else {
			localStorage.setItem(SNOW_STORAGE_KEY, "off");
		}
	} catch {
		// Storage blocked: the switch still works until the page reloads.
	}
	for (const listener of snowListeners) {
		listener();
	}
}

/** The viewer's snow switch (on unless they turned it off on this device). */
export function useSnowSetting(): [boolean, (enabled: boolean) => void] {
	const enabled = useSyncExternalStore(subscribeSnow, readSnow, () => true);
	return [enabled, setSnowEnabled];
}

/* Reduced motion. */

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeMotion(listener: () => void) {
	const query = window.matchMedia(REDUCED_MOTION);
	query.addEventListener("change", listener);
	return () => query.removeEventListener("change", listener);
}

export function usePrefersReducedMotion(): boolean {
	return useSyncExternalStore(
		subscribeMotion,
		() => window.matchMedia(REDUCED_MOTION).matches,
		() => true
	);
}

/**
 * Decorations (hats, snow caps, lights) show while a season is on and the
 * quiet look is off.
 */
export function useSeasonDecor(): Season | null {
	const season = useSeason();
	const { look } = useLook();
	return look.quiet ? null : season;
}

/** Snow falls when a snowy season is on, the viewer wants it and nothing says no. */
export function useSnowFalling(): boolean {
	const season = useSeasonDecor();
	const [enabled] = useSnowSetting();
	const reducedMotion = usePrefersReducedMotion();
	return season === "christmas" && enabled && !reducedMotion;
}
