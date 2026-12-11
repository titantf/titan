"use client";

import { useEffect, useState } from "react";

/** The time, ticking every `every` ms (default 30 s), for countdowns. */
export function useNow(every = 30_000): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const id = setInterval(() => setNow(Date.now()), every);
		return () => clearInterval(id);
	}, [every]);
	return now;
}
