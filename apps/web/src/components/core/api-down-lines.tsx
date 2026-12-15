"use client";

import { useEffect, useState } from "react";

import {
	BACK_SOON,
	localTimePart,
	sgtTime,
	upcomingTime,
} from "@/lib/api-down-copy";

/**
 * "Back about 16:30 SGT (4:30 PM your time)." or "Back soon.". The SGT part
 * renders on the server and in the first client render alike; the visitor's
 * own time is added after hydration (an effect), and left out when their
 * clock reads the same as SGT. No hydration mismatch.
 */
export function BackLine({ until }: { until: string | null }) {
	const sgt = sgtTime(until);
	const [local, setLocal] = useState<string | null>(null);
	useEffect(() => {
		const at = upcomingTime(until);
		setLocal(at ? localTimePart(at) : null);
	}, [until]);
	if (!sgt) {
		return <>{BACK_SOON}</>;
	}
	return (
		<>
			Back about {sgt}
			{local ? ` (${local})` : null}.
		</>
	);
}

/** The quiet re-check line under the copy: "Checking again in 30 s.". */
export function RecheckLine({ secondsLeft }: { secondsLeft: number }) {
	return (
		<>
			{secondsLeft > 0
				? `Checking again in ${secondsLeft} s.`
				: "Checking now."}
		</>
	);
}
