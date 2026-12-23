"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { SETTINGS_QUERY_KEY } from "@/components/core/use-settings";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import {
	checkDeviceZone,
	isTimeZone,
	pickedZone,
	setViewerZone,
} from "@/lib/zone";

/** The browser's zone, read again when the player comes back to the tab. */
function useDeviceZone(): string | null {
	const [zone, setZone] = useState<string | null>(null);
	useEffect(() => {
		const check = () => setZone(checkDeviceZone());
		check();
		window.addEventListener("focus", check);
		document.addEventListener("visibilitychange", check);
		return () => {
			window.removeEventListener("focus", check);
			document.removeEventListener("visibilitychange", check);
		};
	}, []);
	return zone;
}

/**
 * Keeps the site's clock on the viewer's time zone (#960): every formatter
 * in lib/zone.ts reads it. A zone picked by hand in Settings stays; signed
 * out and on Auto (#1476) it follows the browser, also after a flight. On
 * Auto the browser's zone is saved to the account whenever it changed, so
 * the launcher, the game servers, the bot, the birthday and the quiet hours
 * use it too.
 */
export function ViewerZoneSync() {
	const { data: me } = useMe();
	const queryClient = useQueryClient();
	const router = useRouter();
	const device = useDeviceZone();
	// The last zone this tab sent: two devices in two zones don't take turns.
	const sent = useRef<string | null>(null);
	// `undefined` is a viewer that has not loaded: keep the saved zone.
	const known = me !== undefined;
	const picked = pickedZone(me);
	const auto = Boolean(me) && me?.timezoneAuto !== false;
	const saved = me?.timezone ?? null;

	useEffect(() => {
		if (known) {
			setViewerZone(picked);
		}
	}, [known, picked]);

	useEffect(() => {
		if (!(auto && isTimeZone(device)) || device === sent.current) {
			return;
		}
		sent.current = device;
		if (device === saved) {
			return;
		}
		api
			.patch<{ ok: true }>("/api/core/settings/general", {
				detectedTimezone: device,
			})
			.then(() => {
				// Charts the server renders count their days in the saved zone.
				router.refresh();
				return Promise.all([
					queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY }),
					queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEY }),
				]);
			})
			// A zone the API does not know stays unsaved; the site still
			// shows the browser's, and the next visit tries again.
			.catch(() => undefined);
	}, [auto, device, saved, queryClient, router]);

	return null;
}
