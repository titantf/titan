"use client";

import { useEffect, useState } from "react";

import { elapsedMs, readClocks } from "./elapsed";

/**
 * A clock that starts at the server's `now` and steps once a second. The
 * first render returns `initial`, so the server and the browser draw the same
 * countdown. The time on the viewer's own clock (often minutes off) is never
 * used, only how far it went on, so the countdown is right after a sleep too.
 *
 * It restarts from every new `initial`: pass the server time that comes with
 * each auction response (first render, then every poll or push), and the
 * clock is never further off than the latency of the last response.
 */
export function useNow(initial: number): number {
	const [now, setNow] = useState(initial);
	useEffect(() => {
		const started = readClocks();
		const timer = setInterval(() => {
			setNow(initial + elapsedMs(started, readClocks()));
		}, 1000);
		return () => clearInterval(timer);
	}, [initial]);
	return now;
}
