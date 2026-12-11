"use client";

import { cn } from "@hype/ui/lib/utils";
import { useEffect, useRef } from "react";

import { durationLabel, utcLabel } from "./format";
import { useServerNow } from "./hooks";

/**
 * Ticking time left until `to` ("2 d 4 h", "3 h 10 min", "45 s") on the
 * server's clock, with the moment in UTC on hover. Calls `onDone` once when
 * it reaches zero, so the page can ask the server what is true now.
 */
export function TimeLeft({
	to,
	serverNow,
	onDone,
	doneLabel = "0 s",
	className,
}: {
	to: string;
	/** `now` of the response that carried `to`. */
	serverNow: string;
	onDone?: () => void;
	/** Shown once the time has passed. */
	doneLabel?: string;
	className?: string;
}) {
	const left = Date.parse(to) - useServerNow(serverNow);
	const over = left <= 0;
	const fired = useRef(false);
	useEffect(() => {
		if (over && !fired.current) {
			fired.current = true;
			onDone?.();
		}
	}, [over, onDone]);
	return (
		<time
			className={cn("tabular-nums", className)}
			dateTime={to}
			title={utcLabel(to)}
		>
			{over ? doneLabel : durationLabel(left)}
		</time>
	);
}
