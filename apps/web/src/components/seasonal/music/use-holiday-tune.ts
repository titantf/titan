"use client";

import {
	type HolidayTune,
	holidayTuneAt,
	holidayTuneWait,
} from "@hype/contracts/holiday-music";
import { useSyncExternalStore } from "react";

import { parseSeasonOverride, readSeasonPreview } from "@/lib/seasonal-theme";

/** A tab left open looks at the date again this often. */
const RECHECK_MS = 12 * 3_600_000;

function subscribe(listener: () => void) {
	let timer = 0;
	const wait = () => {
		timer = window.setTimeout(
			() => {
				listener();
				wait();
			},
			Math.min(holidayTuneWait(Date.now()), RECHECK_MS)
		);
	};
	wait();
	// A computer that slept wakes up with its timers late.
	document.addEventListener("visibilitychange", listener);
	return () => {
		window.clearTimeout(timer);
		document.removeEventListener("visibilitychange", listener);
	};
}

/** The date's tune; `?season=off` is silent, `?season=christmas` the medley. */
function readTune(): HolidayTune | null {
	const preview = parseSeasonOverride(readSeasonPreview());
	if (preview === "off") {
		return null;
	}
	return preview === "christmas" ? preview : holidayTuneAt(Date.now());
}

/** What the site plays now: the medley, Auld Lang Syne, or null. */
export const useHolidayTune = () =>
	useSyncExternalStore(subscribe, readTune, () => null);
