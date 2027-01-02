import type { Expedition } from "@hype/contracts/pets/expeditions-api";
import { useSyncExternalStore } from "react";

// The trip that was just collected. Pets are collected on many pages and in a
// notification, and what they were collected from is gone by then, so one
// window for the whole site shows what they found (trip-result-host.tsx).

let shown: Expedition | null = null;
const listeners = new Set<() => void>();

function set(trip: Expedition | null) {
	shown = trip;
	for (const listener of listeners) {
		listener();
	}
}

export const showTripResult = (trip: Expedition) => set(trip);
export const closeTripResult = () => set(null);

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export const useShownTrip = (): Expedition | null =>
	useSyncExternalStore(
		subscribe,
		() => shown,
		() => null
	);
