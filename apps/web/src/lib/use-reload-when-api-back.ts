"use client";

import { useEffect, useState } from "react";

import {
	API_DOWN_RECHECK_MS,
	type DownStatus,
	NOTHING_SET,
	statusFromHeaders,
} from "./api-down-copy";
import { apiRecheck } from "./api-recheck";

export interface ApiBackWatch {
	/** Seconds until the next ask; 0 while asking. */
	secondsLeft: number;
	/** The planned stop `/readyz` reported; null until its first answer. */
	status: DownStatus | null;
}

/**
 * While the API-down screen shows: asks the web's `/readyz` (ready only when
 * the API is) every 30 s and reloads the page once it answers 200, counting
 * the seconds down for the "Checking again in N s." line. A hidden tab does
 * not ask; it does at once when it is shown again. The first ask,
 * right away, only reads the planned stop from its headers (a reload then
 * could loop on a page that fails for another reason while the API is up).
 * The first render (server and hydration) is the same fixed state, so there
 * is no hydration mismatch.
 */
export function useReloadWhenApiBack(
	everyMs: number = API_DOWN_RECHECK_MS
): ApiBackWatch {
	const every = Math.max(1, Math.round(everyMs / 1000));
	const [status, setStatus] = useState<DownStatus | null>(null);
	const [secondsLeft, setSecondsLeft] = useState(every);
	useEffect(() => {
		let stopped = false;
		const ask = async (reloadIfReady: boolean, signal?: AbortSignal) => {
			try {
				const res = await fetch("/readyz", { cache: "no-store", signal });
				if (stopped) {
					return;
				}
				setStatus(statusFromHeaders(res.headers));
				if (reloadIfReady && res.ok) {
					stopped = true;
					window.location.reload();
				}
			} catch {
				// The web itself is unreachable: show the copy without a time
				// (never a blank screen) and ask again on the next round.
				if (!stopped) {
					setStatus((current) => current ?? NOTHING_SET);
				}
			}
		};
		ask(false).catch(() => undefined);
		const { seen, tick } = apiRecheck({
			ask: (signal) => ask(true, signal),
			every,
			onLeft: (seconds) => {
				if (!stopped) {
					setSecondsLeft(seconds);
				}
			},
			rests: () => stopped || document.hidden,
		});
		const timer = window.setInterval(tick, 1000);
		document.addEventListener("visibilitychange", seen);
		return () => {
			stopped = true;
			window.clearInterval(timer);
			document.removeEventListener("visibilitychange", seen);
		};
	}, [every]);
	return { secondsLeft, status };
}
