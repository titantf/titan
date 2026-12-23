"use client";

import { useSyncExternalStore } from "react";

import {
	deviceZone,
	subscribeViewerZone,
	viewerZone,
	zonePlace,
} from "@/lib/zone";

/**
 * The zone every time on the site shows in (#960), for components that must
 * draw again when the account's zone changes. The server and the hydration
 * pass see the server's zone, so the markup matches; the browser's answer
 * follows right after.
 */
export function useViewerZone(): string {
	return useSyncExternalStore(subscribeViewerZone, viewerZone, deviceZone);
}

const serverZone = () => "UTC";

/** `useViewerZone`, but "UTC" on the server and while hydrating, so text built from it matches. */
export function useShownZone(): string {
	return useSyncExternalStore(subscribeViewerZone, viewerZone, serverZone);
}

/** "Asia/Singapore": the zone a date field is typed in, for its label (#1476). */
export function useZonePlace(): string {
	return zonePlace(useShownZone());
}
