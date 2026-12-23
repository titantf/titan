"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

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
 * Milliseconds until `at`, null until mounted (the server does not know the
 * viewer's clock), looked at again twice a minute.
 */
function useTimeLeft(at: string): number | null {
	const [now, setNow] = useState<number | null>(null);
	useEffect(() => {
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(timer);
	}, []);
	return now === null ? null : new Date(at).getTime() - now;
}

/** "Changes hands in 5 h 12 min", on each title. */
export function ChangesHands({ at }: { at: string }) {
	const left = useTimeLeft(at);
	if (left === null) {
		return null;
	}
	return left <= 0
		? "Changes hands any minute now"
		: `Changes hands in ${timeLeftText(left)}`;
}

/**
 * The schedule line of a section: the fixed time as written (UTC, with the
 * viewer's own from `ResetClock`), and how long that is from now. `onDue` runs
 * once when the moment has passed, so the page can load the new holders.
 */
export function MovesIn({
	at,
	children,
	onDue,
}: {
	/** ISO time of the move. */
	at: string;
	/** The fixed schedule: "Titles move at" and a `ResetClock`. */
	children: ReactNode;
	onDue?: () => void;
}) {
	const left = useTimeLeft(at);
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
		<p className="text-[13px] text-muted-foreground tabular-nums">
			{children}
			{tail}.
		</p>
	);
}
