"use client";

import { useEffect, useState } from "react";

/**
 * A clock that starts at the server's `now` and steps once a second. The
 * first render returns `initial`, so the server and the browser draw the same
 * countdown; the viewer's own clock (often minutes off) is never read.
 *
 * It restarts from every new `initial`: pass the server time that comes with
 * each auction response (first render, then every poll or push), and the
 * clock is never further off than the latency of the last response.
 */
export function useNow(initial: number): number {
	const [now, setNow] = useState(initial);
	useEffect(() => {
		const started = performance.now();
		const timer = setInterval(() => {
			const elapsed = Math.round((performance.now() - started) / 1000) * 1000;
			setNow(initial + elapsed);
		}, 1000);
		return () => clearInterval(timer);
	}, [initial]);
	return now;
}
