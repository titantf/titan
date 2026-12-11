"use client";

import { cn } from "@hype/ui/lib/utils";
import { useEffect, useState } from "react";

/**
 * Time left as short words: "2d 4h", "7h 12m", "7h", "12m". Minutes round
 * up, so the last half minute still reads "1m". Null once the time is up.
 */
export function formatCountdown(ms: number): string | null {
	if (!Number.isFinite(ms) || ms <= 0) {
		return null;
	}
	const minutes = Math.ceil(ms / 60_000);
	const days = Math.floor(minutes / 1440);
	const hours = Math.floor((minutes % 1440) / 60);
	const mins = minutes % 60;
	if (days > 0) {
		return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
	}
	if (hours > 0) {
		return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
	}
	return `${mins}m`;
}

/** "New in 7h 12m", or "New contracts any moment" once the time is up. */
export function countdownLabel(resetsAt: string, now: number): string {
	const left = formatCountdown(new Date(resetsAt).getTime() - now);
	return left ? `New in ${left}` : "New contracts any moment";
}

/**
 * The current time, updated on each minute boundary (and when the tab comes
 * back), which is as often as a minute countdown changes.
 */
export function useMinuteNow(): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		let timer: ReturnType<typeof setTimeout>;
		const schedule = () => {
			const t = Date.now();
			setNow(t);
			timer = setTimeout(schedule, 60_000 - (t % 60_000) + 50);
		};
		schedule();
		const onVisible = () => {
			if (!document.hidden) {
				clearTimeout(timer);
				schedule();
			}
		};
		document.addEventListener("visibilitychange", onVisible);
		return () => {
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", onVisible);
		};
	}, []);
	return now;
}

/** "New in 7h 12m", live each minute. */
export function ContractCountdown({
	resetsAt,
	className,
}: {
	resetsAt: string;
	className?: string;
}) {
	const now = useMinuteNow();
	return (
		<time
			className={cn("tabular-nums", className)}
			dateTime={resetsAt}
			suppressHydrationWarning
			title={new Date(resetsAt).toUTCString()}
		>
			{countdownLabel(resetsAt, now)}
		</time>
	);
}
