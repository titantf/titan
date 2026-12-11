"use client";

import { useEffect, useRef, useState } from "react";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "3 d 4 h", "5 h 12 min", "12 min", "less than a minute". */
export function timeLeftText(ms: number): string {
	if (ms < MINUTE) {
		return "less than a minute";
	}
	const days = Math.floor(ms / DAY);
	const hours = Math.floor((ms % DAY) / HOUR);
	const minutes = Math.floor((ms % HOUR) / MINUTE);
	if (days > 0) {
		return hours > 0 ? `${days} d ${hours} h` : `${days} d`;
	}
	if (hours > 0) {
		return minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`;
	}
	return `${minutes} min`;
}

/**
 * The schedule line of a section: the fixed time in UTC as written, and how
 * long that is from now. The countdown appears after mount (the server does
 * not know the viewer's clock) and updates twice a minute. `onDue` runs once
 * when the moment has passed, so the page can load the new holders.
 */
export function MovesIn({
	at,
	children,
	onDue,
}: {
	/** ISO time of the move. */
	at: string;
	/** The fixed schedule, e.g. "Titles move at 00:00 UTC". */
	children: string;
	onDue?: () => void;
}) {
	const [now, setNow] = useState<number | null>(null);
	useEffect(() => {
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(timer);
	}, []);
	const left = now === null ? null : new Date(at).getTime() - now;
	const due = left !== null && left <= 0;
	// Once per moment: a new `at` (the next period) arms it again.
	const firedFor = useRef<string | null>(null);
	useEffect(() => {
		if (due && firedFor.current !== at) {
			firedFor.current = at;
			onDue?.();
		}
	}, [at, due, onDue]);
	let tail = "";
	if (left !== null) {
		tail = due ? ", any minute now" : `, in ${timeLeftText(left)}`;
	}
	return (
		<p className="text-muted-foreground text-[13px] tabular-nums">
			{children}
			{tail}.
		</p>
	);
}
