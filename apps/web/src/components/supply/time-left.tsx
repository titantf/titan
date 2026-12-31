"use client";

import { cn } from "@hype/ui/lib/utils";
import { useEffect, useRef } from "react";

import { durationLabel } from "./format";
import { useServerNow } from "./hooks";
import { useMomentLabels } from "./moment-label";

interface TimeLeftProps {
	className?: string;
	/** Shown once the time has passed. */
	doneLabel?: string;
	onDone?: () => void;
	/** `now` of the response that carried `to`. */
	serverNow: string;
	to: string;
}

/**
 * Ticking time left until `to` ("2 d 4 h", "3 h 10 min", "45 s") on the
 * server's clock, with the moment in UTC on hover. Calls `onDone` once when
 * it reaches zero, so the page can ask the server what is true now. A new `to`
 * is a new countdown, with an end of its own.
 */
export function TimeLeft(props: TimeLeftProps) {
	return <Countdown key={props.to} {...props} />;
}

function Countdown({
	to,
	serverNow,
	onDone,
	doneLabel = "0 s",
	className,
}: TimeLeftProps) {
	const { moment } = useMomentLabels();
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
			title={moment(to)}
		>
			{over ? doneLabel : durationLabel(left)}
		</time>
	);
}
