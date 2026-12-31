// The "Seasonal effects" setting (pages/settings.tsx) and what the title
// bar shows (components/season-particles.tsx). Kept in this window's storage,
// like the theme (lib/theme.ts): it is a look, not a backend setting. A
// Preview shows one season for a few seconds whatever the date or the switch.
// Nothing falls when the system asks for reduced motion or in low performance
// mode (lib/lite.ts).
import {
	prefersReducedMotion,
	subscribeReducedMotion,
} from "@hype/site/lib/a11y";
import { useSyncExternalStore } from "react";

import { type Season, type SeasonId, seasonById, seasonOn } from "./season";
import { watchTime } from "./use-now";

const STORAGE_KEY = "seasonal-effects";
export const PREVIEW_MS = 5000;

function readEnabled(): boolean {
	try {
		return localStorage.getItem(STORAGE_KEY) !== "off";
	} catch {
		return true;
	}
}

let enabled = readEnabled();
let preview: SeasonId | null = null;
let previewTimer: ReturnType<typeof setTimeout> | undefined;
const subscribers = new Set<() => void>();

function notify() {
	for (const fn of subscribers) {
		fn();
	}
}

export function setSeasonalEffects(next: boolean) {
	enabled = next;
	try {
		if (next) {
			localStorage.removeItem(STORAGE_KEY);
		} else {
			localStorage.setItem(STORAGE_KEY, "off");
		}
	} catch {
		// Not saved (storage unavailable); still applied.
	}
	notify();
}

/** Shows `id` in the title bar for PREVIEW_MS. */
export function previewSeason(id: SeasonId) {
	clearTimeout(previewTimer);
	preview = id;
	previewTimer = setTimeout(() => {
		preview = null;
		notify();
	}, PREVIEW_MS);
	notify();
}

function subscribe(fn: () => void) {
	subscribers.add(fn);
	const stops = [subscribeReducedMotion(fn), watchTime(fn)];
	return () => {
		subscribers.delete(fn);
		for (const stop of stops) {
			stop();
		}
	};
}

/** Holds the day's season, so an open launcher changes it at midnight. */
export const snapshot = () =>
	[
		enabled,
		preview ?? "",
		prefersReducedMotion(),
		seasonOn(new Date())?.id ?? "",
	].join(":");

/**
 * The switch, the season being previewed, whether nothing may move (reduced
 * motion or low performance mode), and the season to show now (null: nothing falls).
 */
export function useSeasonalEffects() {
	const [on, previewing, reduced, today] = useSyncExternalStore(
		subscribe,
		snapshot
	).split(":");
	const reducedMotion = reduced === "true";
	const previewed = previewing ? seasonById(previewing) : null;
	const current = today ? seasonById(today) : null;
	let shown: Season | null = null;
	if (!reducedMotion) {
		shown = previewed ?? (on === "true" ? current : null);
	}
	return {
		enabled: on === "true",
		preview: previewed,
		reducedMotion,
		shown,
	};
}
