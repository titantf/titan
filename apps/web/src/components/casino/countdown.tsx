"use client";

import { useEffect, useState } from "react";

import { useServerNow } from "@/hooks/use-server-now";

import { formatDuration } from "./format";

/**
 * Ticking "1d 2h 3m 4s" until `to`, a time of the server; shows `endedLabel`
 * afterwards.
 */
export function Countdown({
	to,
	endedLabel = "Ending…",
}: {
	to: string | Date;
	endedLabel?: string;
}) {
	const target = new Date(to).getTime();
	const now = useServerNow();
	const left = Math.round((target - now) / 1000);
	if (left <= 0) {
		return <span className="text-warning">{endedLabel}</span>;
	}
	return (
		<span className="font-mono tabular-nums" suppressHydrationWarning>
			{formatDuration(left)}
		</span>
	);
}

/** Relative time that re-renders every 30s ("3 minutes ago"). */
export function LiveTimeAgo({ date }: { date: string | Date }) {
	const [, setTick] = useState(0);
	useEffect(() => {
		const id = setInterval(() => setTick((t) => t + 1), 30_000);
		return () => clearInterval(id);
	}, []);
	const seconds = Math.round((Date.now() - new Date(date).getTime()) / 1000);
	return (
		<span suppressHydrationWarning>
			{seconds < 60
				? "just now"
				: `${formatDuration(seconds).split(" ").slice(0, 2).join(" ")} ago`}
		</span>
	);
}
