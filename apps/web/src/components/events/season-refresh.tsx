"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const CHECK_MS = 60_000;
/** The answer behind the page is shared for a minute: ask once that is over. */
const SETTLE_MS = 120_000;

/**
 * Loads the page's data again once a seasonal event starts or ends, or a new
 * UTC day changes what is coming up, so a tab left open does not keep an old
 * state. The countdowns run by themselves (SeasonCountdown).
 * `now` and `at` (nextSeasonalChange) are the server's: only the time since
 * then counts, so a wrong clock on the device does not matter. Sleep stops
 * timers, so it looks at the clock each minute.
 */
export function SeasonRefresh({ at, now }: { at: number; now: number }) {
	const router = useRouter();
	useEffect(() => {
		const opened = Date.now();
		const wait = at - now + SETTLE_MS;
		const timer = window.setInterval(() => {
			const early = Date.now() - opened < wait;
			// Without a network a refresh would end on the browser's error page.
			if (early || document.hidden || !navigator.onLine) {
				return;
			}
			window.clearInterval(timer);
			router.refresh();
		}, CHECK_MS);
		return () => window.clearInterval(timer);
	}, [at, now, router]);
	return null;
}
