"use client";

import { useEffect, useState } from "react";

import { formatDuration } from "@/components/casino/format";
import { useHydrated } from "@/hooks/use-hydrated";
import { useNow } from "@/hooks/use-now";

/** The launch of TITAN 2.0 (#505). */
export const TITAN2_LAUNCH = "2027-01-01T00:00:00Z";

/** Whole seconds to the launch: 0 or less once it is out. */
export const secondsToLaunch = (now: number): number =>
	Math.round((Date.parse(TITAN2_LAUNCH) - now) / 1000);

const LOCAL = new Intl.DateTimeFormat(undefined, {
	day: "numeric",
	hour: "2-digit",
	minute: "2-digit",
	month: "long",
	weekday: "long",
});

/**
 * The launch line under the TITAN 2.0 title: the date in UTC, a ticking
 * countdown, and the same moment in the reader's own time zone once the
 * browser knows it. After launch it reads "Out now". The server's page may be
 * older than the launch, so it holds the date only, without the clock.
 */
export function LaunchCountdown() {
	const target = Date.parse(TITAN2_LAUNCH);
	const now = useNow();
	const hydrated = useHydrated();
	const [local, setLocal] = useState<string | null>(null);
	useEffect(() => {
		setLocal(LOCAL.format(target));
	}, [target]);
	const left = secondsToLaunch(now);

	if (hydrated && left <= 0) {
		return (
			<p className="t2-launch t2-launch--out">
				<b>Out now</b>
			</p>
		);
	}
	return (
		<p className="t2-launch">
			<span className="t2-launch__label">
				{hydrated ? "Launches " : ""}Friday 1&nbsp;January&nbsp;2027,
				00:00&nbsp;UTC
			</span>
			<time className="t2-launch__clock" dateTime={TITAN2_LAUNCH}>
				{hydrated ? formatDuration(left) : "\u00a0"}
			</time>
			{local ? (
				<span className="t2-launch__local">{local} your time</span>
			) : null}
		</p>
	);
}
