"use client";

import { cn } from "@hype/ui/lib/utils";
import { useEffect, useRef, useState } from "react";

import { serverAhead } from "@/lib/server-clock";

const pad = (n: number) => String(n).padStart(2, "0");

/** "03:12:44", or "2 days 03:12:44" from a day up. */
export function formatCountdown(ms: number): string {
	const total = Math.max(0, Math.floor(ms / 1000));
	const days = Math.floor(total / 86_400);
	const clock = `${pad(Math.floor((total % 86_400) / 3600))}:${pad(
		Math.floor((total % 3600) / 60)
	)}:${pad(total % 60)}`;
	if (days === 0) {
		return clock;
	}
	return `${days} ${days === 1 ? "day" : "days"} ${clock}`;
}

/** The same span for screen readers, in words and without seconds. */
function spoken(ms: number): string {
	const minutes = Math.max(0, Math.ceil(ms / 60_000));
	const hours = Math.floor(minutes / 60);
	const rest = minutes % 60;
	const parts: string[] = [];
	if (hours > 0) {
		parts.push(`${hours} ${hours === 1 ? "hour" : "hours"}`);
	}
	if (rest > 0 || hours === 0) {
		parts.push(`${rest} ${rest === 1 ? "minute" : "minutes"}`);
	}
	return parts.join(" ");
}

/** Milliseconds until `target` by titan.tf's clock, also on a PC that is off. */
export const timeLeft = (target: number): number =>
	target - (Date.now() + serverAhead());

/** How long after a call of `onDone` the next one comes while `to` stays. */
const ASK_AGAIN_MS = 15_000;

/**
 * Whether the time is up and `onDone` is due: at zero, then every 15 seconds.
 * `sinceAsked` is the time since the last call, null before the first.
 */
export const shouldAsk = (left: number, sinceAsked: number | null): boolean =>
	left <= 0 && (sinceAsked === null || sinceAsked >= ASK_AGAIN_MS);

/**
 * A clock that counts down to `to` (an ISO moment), once a second. The
 * server and the first client render show an empty slot of the same width, so
 * hydration never disagrees about the time. `onDone` fires when it
 * reaches zero, and again every 15 seconds until `to` changes: one answer can
 * come too early or get lost (#6614). Screen readers get the span in words (not
 * every second).
 */
export function Countdown({
	to,
	onDone,
	className,
}: {
	to: string;
	onDone?: () => void;
	className?: string;
}) {
	const target = Date.parse(to);
	const [left, setLeft] = useState<number | null>(null);
	const done = useRef(onDone);

	useEffect(() => {
		done.current = onDone;
	}, [onDone]);

	useEffect(() => {
		let askedAt: number | null = null;
		const tick = () => {
			const ms = timeLeft(target);
			setLeft(Math.max(0, ms));
			const now = performance.now();
			if (shouldAsk(ms, askedAt === null ? null : now - askedAt)) {
				askedAt = now;
				done.current?.();
			}
		};
		tick();
		const timer = window.setInterval(tick, 1000);
		return () => window.clearInterval(timer);
	}, [target]);

	return (
		<span className={cn("tabular-nums", className)} role="timer">
			<span aria-hidden="true" className={left === null ? "invisible" : ""}>
				{formatCountdown(left ?? 0)}
			</span>
			<span className="sr-only">{left === null ? "" : spoken(left)}</span>
		</span>
	);
}
