"use client";

import { useSyncExternalStore } from "react";

import { formatUtcDateTime, formatViewerDateTime } from "@/lib/utc";

/** Nothing to listen to: the text only swaps once, on hydration. */
const subscribe = () => () => undefined;

/**
 * A hunt time on the viewer's own clock ("14 Dec 2026, 20:00 GMT+8"). The
 * server and the hydrating browser both render the same UTC text
 * ("14 Dec 2026, 12:00 UTC"), then the browser swaps in its local time, so
 * there is no hydration mismatch. Invalid input renders nothing.
 */
export function LegendsHuntTime({ value }: { value: string }) {
	const text = useSyncExternalStore(
		subscribe,
		() => formatViewerDateTime(value),
		() => formatUtcDateTime(value)
	);
	if (!text) {
		return null;
	}
	return (
		<time dateTime={value} suppressHydrationWarning>
			{text}
		</time>
	);
}
