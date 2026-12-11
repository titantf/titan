"use client";

import { useEffect, useState } from "react";

/**
 * The hub's one clock: it starts at the server's `now` and moves with the
 * time since the page mounted, so a wrong device clock cannot shift a
 * countdown. It redraws once a second.
 */
export function useHubClock(serverNow: number): number {
	const [now, setNow] = useState(serverNow);
	useEffect(() => {
		const mountedAt = Date.now();
		const tick = () => setNow(serverNow + (Date.now() - mountedAt));
		tick();
		const timer = setInterval(tick, 1000);
		return () => clearInterval(timer);
	}, [serverNow]);
	return now;
}

const PARTS = {
	day: "numeric",
	hour: "numeric",
	minute: "2-digit",
	month: "short",
	weekday: "short",
} as const;
const UTC = new Intl.DateTimeFormat("en-US", { ...PARTS, timeZone: "UTC" });
const UTC_YEAR = new Intl.DateTimeFormat("en-US", {
	...PARTS,
	timeZone: "UTC",
	year: "numeric",
});
const LOCAL = new Intl.DateTimeFormat("en-US", PARTS);
const LOCAL_YEAR = new Intl.DateTimeFormat("en-US", {
	...PARTS,
	year: "numeric",
});

/**
 * A point in time in the viewer's own time zone: "Wed, Dec 2, 2:00 PM", with
 * the year when it is far off. The server cannot know the zone, so the first
 * paint is in UTC and says so; the hover title always carries the UTC time.
 */
export function LocalTime({
	date,
	nowMs,
	className,
}: {
	date: string | number;
	nowMs: number;
	className?: string;
}) {
	const [mounted, setMounted] = useState(false);
	useEffect(() => setMounted(true), []);
	const at = new Date(date);
	const far = Math.abs(at.getTime() - nowMs) > 300 * 86_400_000;
	const utc = `${(far ? UTC_YEAR : UTC).format(at)} UTC`;
	const text = mounted ? (far ? LOCAL_YEAR : LOCAL).format(at) : utc;
	return (
		<time className={className} dateTime={at.toISOString()} title={utc}>
			{text}
		</time>
	);
}
